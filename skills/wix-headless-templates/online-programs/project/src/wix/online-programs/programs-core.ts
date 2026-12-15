// Program rules and DTO mapping — transport-agnostic, imported by BOTH transports: ./programs.ts (the
// SDK, managed Astro and React) and the REST twin in templates/online-programs/rest/programs.ts
// (fetch, a static site or a port to another language). Every rule about which programs list, the
// start label, the one-time price, the image and the outline lives HERE, once. A raw entity may come
// from the SDK (`_id`, image as a `wix:image://` string) or from REST (`id`, image as { id, url });
// the mappers accept both. Imports are type-only so a strip to JS emits no imports.
// docs: https://dev.wix.com/docs/api-reference/business-management/online-programs/programs/introduction.md
import type { OutlineSection, OutlineStep, ProgramAccess, ProgramDetail, ProgramSummary, StepType } from "./types";

/** A raw Online Programs V3 entity as either transport returns it. */
export type Raw = Record<string, any>;
/** Media value + size → https URL. Injected: the SDK transport scales through @wix/sdk, REST through the URL form. */
export type ImgSrc = (value: any, width: number, height: number) => string;

export const rawId = (raw: Raw | undefined): string => raw?._id ?? raw?.id ?? "";

/**
 * True when a transport error is a 404 (an unknown slug or id, no join application yet). REST's
 * WixApiError carries `status`; an SDK error carries the HTTP status on `response.status` or the code
 * NOT_FOUND in `details.applicationError`.
 */
export function isNotFound(e: unknown): boolean {
  const err = e as Raw;
  return err?.status === 404 || err?.response?.status === 404 || err?.httpStatus === 404 || err?.details?.applicationError?.code === "NOT_FOUND";
}

// ---- queries --------------------------------------------------------------------------------------

export interface ProgramsQueryOptions {
  /** Page size, 1–100, default 50. */
  limit?: number;
  /** The page's offset, default 0. */
  offset?: number;
}

/** The most programs a listing reads, whatever the page size; the most step pages a section reads (a program holds up to 3000 steps). */
export const MAX_PROGRAMS = 2000;
export const MAX_STEP_PAGES = 30;

/** Whether an offset-paged Query Programs answer has a next page: `hasNext`, else `total` against the rows read. */
export function hasNextOffsetPage(meta: Raw | undefined, offset: number, rows: number): boolean {
  if (!rows) return false;
  if (typeof meta?.hasNext === "boolean") return meta.hasNext;
  return typeof meta?.total === "number" && offset + rows < meta.total;
}

/**
 * The Query Programs body both transports send: published programs only, newest first, offset
 * paging. A visitor never gets drafts; ENDED programs are left out because nobody can join them.
 * SECRET programs are dropped by `toSummaries` (they are for invited members only). The listing
 * reads every page: a site with more programs than one page must list them all.
 */
export function programsQuery({ limit = 50, offset = 0 }: ProgramsQueryOptions = {}): Raw {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error("limit must be between 1 and 100.");
  if (!Number.isInteger(offset) || offset < 0) throw new Error("offset must be 0 or more.");
  return {
    filter: { status: { $eq: "PUBLISHED" } },
    sort: [{ fieldName: "createdDate", order: "DESC" }],
    paging: offset ? { limit, offset } : { limit },
  };
}

/**
 * The Query Steps body for one section: its steps in order, 100 a page. A section can hold more,
 * so the outline reads every page: the next page sends the cursor alone (the cursor keeps the
 * filter and the order).
 */
export function sectionStepsQuery(sectionId: string, cursor?: string): Raw {
  if (cursor) return { cursorPaging: { limit: 100, cursor } };
  if (!sectionId) throw new Error("A section id is required.");
  return {
    filter: { sectionId },
    sort: [{ fieldName: "ordering", order: "ASC" }],
    cursorPaging: { limit: 100 },
  };
}

// ---- labels ---------------------------------------------------------------------------------------

export interface FormatOptions {
  /**
   * BCP 47 locale for dates and money. Default undefined = the runtime's locale — in a browser the
   * visitor's, on Astro SSR the SERVER's. A brief with a known market pins it ("en-GB").
   */
  locale?: string;
}

/** "YYYY-MM-DD" → "Jan 12, 2027" in the given locale. The date is a calendar day, so it is formatted in UTC (no shift). */
export function formatDay(day: string, locale?: string): string {
  if (!/^\d{4}-\d{2}-\d{2}/.test(day)) return "";
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(d);
}

/** A decimal-string amount in the program's currency → "$49.00"; "" when absent or zero. */
export function formatPrice(money: Raw | undefined, locale?: string): string {
  const n = Number(money?.value);
  if (money?.value == null || money.value === "" || !Number.isFinite(n) || n === 0) return "";
  if (!money.currency) return new Intl.NumberFormat(locale).format(n);
  try {
    return new Intl.NumberFormat(locale, { style: "currency", currency: money.currency }).format(n);
  } catch {
    return `${money.value} ${money.currency}`;
  }
}

// ---- image ----------------------------------------------------------------------------------------

export const PROGRAM_IMAGE_WIDTH = 1200;
export const PROGRAM_IMAGE_HEIGHT = 675;
/** height / width — pass to imgAttrs(program.imageUrl, sizes, PROGRAM_IMAGE_RATIO). */
export const PROGRAM_IMAGE_RATIO = PROGRAM_IMAGE_HEIGHT / PROGRAM_IMAGE_WIDTH;

/** `description.image`: the SDK hands a `wix:image://…` string; REST an object { id, url }. "" when none. */
export function programImage(raw: Raw): string {
  const img = raw.description?.image;
  if (!img) return "";
  if (typeof img === "string") return img;
  if (img.url) return String(img.url);
  return img.id ? `wix:image://v1/${img.id}/${img.id}` : "";
}

// ---- mappers --------------------------------------------------------------------------------------

const ACCESS: ProgramAccess[] = ["PUBLIC", "PRIVATE", "SECRET"];
const STEP_TYPES: StepType[] = ["ARTICLE", "VIDEO", "QUIZ"];

export function toSummary(raw: Raw, imgSrc: ImgSrc, { locale }: FormatOptions = {}): ProgramSummary {
  const timeline: Raw = raw.timeline ?? {};
  const selfPaced = timeline.selfPaced === true;
  const startDate = !selfPaced && typeof timeline.startDate === "string" ? timeline.startDate.slice(0, 10) : "";
  const image = programImage(raw);
  const access = raw.restrictions?.accessType;
  return {
    id: rawId(raw),
    slug: raw.seo?.slug || rawId(raw),
    title: raw.description?.title ?? "",
    description: raw.description?.details ?? "",
    imageUrl: image ? imgSrc(image, PROGRAM_IMAGE_WIDTH, PROGRAM_IMAGE_HEIGHT) : "",
    selfPaced,
    startDate,
    startLabel: selfPaced ? "Start any time" : startDate ? `Starts ${formatDay(startDate, locale)}` : "",
    durationInDays: !selfPaced && Number.isFinite(Number(timeline.durationInDays)) && timeline.durationInDays != null ? Number(timeline.durationInDays) : null,
    stepCount: Number(raw.contentSummary?.stepCount ?? 0),
    sectionCount: Number(raw.contentSummary?.sectionCount ?? 0),
    price: formatPrice(raw.price, locale),
    access: ACCESS.includes(access) ? access : "PUBLIC",
  };
}

/** Raw programs → tiles: published and not SECRET (a secret program is for invited members only). */
export function toSummaries(raws: Raw[], imgSrc: ImgSrc, options: FormatOptions = {}): ProgramSummary[] {
  return raws
    .filter((r) => (r.status ?? "PUBLISHED") === "PUBLISHED" && r.restrictions?.accessType !== "SECRET")
    .map((r) => toSummary(r, imgSrc, options));
}

export function toOutlineStep(raw: Raw): OutlineStep {
  const type = raw.stepType;
  return {
    id: rawId(raw),
    sectionId: raw.sectionId ?? "",
    title: raw.description?.title ?? "",
    type: STEP_TYPES.includes(type) ? type : "ARTICLE",
    preview: raw.previewAvailable === true,
  };
}

/**
 * Sections (any order) + their raw steps → the outline, sections by `ordering`, steps by `ordering`.
 * `stepsBySection` maps a section id to its raw steps.
 */
export function toOutline(sections: Raw[], stepsBySection: Record<string, Raw[]>): OutlineSection[] {
  const byOrder = (a: Raw, b: Raw) => Number(a.ordering ?? 0) - Number(b.ordering ?? 0);
  return [...sections].sort(byOrder).map((s) => ({
    id: rawId(s),
    title: s.description?.title ?? "",
    delayInDays: Number(s.delayInDays ?? 0) || 0,
    steps: [...(stepsBySection[rawId(s)] ?? [])].sort(byOrder).map(toOutlineStep),
  }));
}

export function toDetail(raw: Raw, outline: OutlineSection[], imgSrc: ImgSrc, options: FormatOptions = {}): ProgramDetail {
  return {
    ...toSummary(raw, imgSrc, options),
    resolveStepsInOrder: raw.restrictions?.resolveStepsInOrder === true,
    hideFutureSteps: raw.restrictions?.hideFutureSteps === true,
    freePreview: hasFreePreview(raw),
    sections: outline,
  };
}

/** True when the program has Freemium on (`freemiumSettings.enabled`): its outline reads `previewAvailable` per step. */
export function hasFreePreview(raw: Raw | null | undefined): boolean {
  // Wix opens a preview on a published program only (an ended one keeps its setting).
  return raw?.status === "PUBLISHED" && raw?.freemiumSettings?.enabled === true;
}

/** Query Steps `fields` for a program with a free preview: each step then says whether it is in it. */
export const PREVIEW_FIELDS = ["PREVIEW_AVAILABLE"] as const;

/** True for a program a page may show: published, or ended (its page stays readable). */
export function isViewable(raw: Raw | null | undefined): boolean {
  return !!raw && (raw.status === "PUBLISHED" || raw.status === "ENDED");
}
