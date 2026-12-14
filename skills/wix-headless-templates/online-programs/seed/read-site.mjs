// What the site holds as online programs: every program with its status, pace and outline counts.
//   node <SKILL_ROOT>/templates/online-programs/seed/read-site.mjs [--site <siteId>] [--limit <n>]
import { runReader } from "../../shared/seed/read-site.mjs";

const ONLINE_PROGRAMS_APP_ID = "2936472a-a1ed-4ae5-9f71-614313a9f4e7";
const D = "https://dev.wix.com/docs/api-reference/business-management/online-programs";

await runReader({
  vertical: "online-programs",
  appId: ONLINE_PROGRAMS_APP_ID,
  async read(api, { limit }) {
    const r = await api.call({ path: "/online-programs/v3/programs/query", body: { query: { paging: { limit } } }, docs: `${D}/programs/query-programs` });
    const programs = r.programs ?? [];
    return {
      programCount: r.pagingMetadata?.total ?? programs.length,
      programs: programs.map((p) => ({
        title: p.description?.title ?? null,
        slug: p.seo?.slug ?? null,
        status: p.status,
        access: p.restrictions?.accessType ?? null,
        pace: p.timeline?.selfPaced ? "self-paced" : `scheduled from ${p.timeline?.startDate ?? "?"}`,
        price: p.price?.value ? `${p.price.value} ${p.price.currency ?? ""}`.trim() : null,
        sections: p.contentSummary?.sectionCount ?? 0,
        steps: p.contentSummary?.stepCount ?? 0,
        image: !!p.description?.image,
      })),
    };
  },
});
