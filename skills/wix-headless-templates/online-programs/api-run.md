# Online programs: the calls of a build through the Wix tools

For steps 4 and 5 of the cold start (`wix-headless-cold-start/headless-kit.md`): the call that
creates the programs, what the pages import, and the visitor read for the check. Install the
members layer too (`solutions: ['members', 'online-programs']`): joining and the lessons are member
calls.

## Step 4: create the programs

One `ExecuteWixAPI` function with `siteId` and `scope: 'site'`. Change only the content at the top.
It is additive: a program whose title the site already has is skipped. Each program is created as a
draft with its sections and lessons, connected to its plans (`planIds`, ids of pricing plans on the
site — create them first with the pricing-plans call), then published.

```javascript
async function run() {
  const content = {
    programs: [
      { title: '8-Week Yoga Foundations', slug: 'yoga-foundations',
        description: 'Eight weeks of short, guided lessons. A new week opens every seven days.',
        planIds: [],
        sections: [
          { title: 'Week 1: Breath and posture', delayInDays: 0, steps: [
            { title: 'Welcome', paragraphs: ['Find a quiet space and a mat.'] },
            { title: 'Lesson 1: Mountain pose', type: 'VIDEO', videoUrl: '', paragraphs: ['Hold the pose for five breaths.'] } ] },
          { title: 'Week 2: Standing flow', delayInDays: 7, steps: [
            { title: 'Lesson 2: Warrior one', paragraphs: ['Step back and bend the front knee.'] } ] } ] }
    ]
  };

  const api = async (method, path, body) =>
    (await wix.request({ scope: 'site', method, url: `https://www.wixapis.com${path}`, body })).data;
  const OP_APP = '2936472a-a1ed-4ae5-9f71-614313a9f4e7';
  const OP = '/online-programs/v3';
  const ricos = (paragraphs) => JSON.stringify({ metadata: { version: 1 }, nodes: paragraphs.map((text, i) => ({
    type: 'PARAGRAPH', id: `p${i}`, paragraphData: { textStyle: { textAlignment: 'AUTO' } },
    nodes: [{ type: 'TEXT', id: '', nodes: [], textData: { text, decorations: [] } }] })) });
  const failed = [];

  try {
    await api('POST', '/apps-installer-service/v1/app-instance/install',
      { tenant: { tenantType: 'SITE', id: siteId }, appInstance: { appDefId: OP_APP, enabled: true } });
  } catch (e) { /* already installed */ }

  // Every program of the site by title, all pages: a title that exists is left alone.
  const existing = new Set();
  for (let offset = 0; ;) {
    const r = await api('POST', `${OP}/programs/query`, { query: { paging: { limit: 100, offset } } });
    const page = r.programs || [];
    for (const x of page) if (x.description && x.description.title) existing.add(x.description.title);
    offset += page.length;
    const meta = r.pagingMetadata || {};
    if (!page.length || !(meta.hasNext != null ? meta.hasNext : offset < (meta.total || 0))) break;
  }
  const made = [];
  const previews = new Map(); // program id → { n, steps }: the free previews to turn on
  for (const p of content.programs) {
    if (existing.has(p.title)) { made.push({ title: p.title, skipped: 'exists' }); continue; }
    let program = null;
    const steps = []; // { sectionId, stepId } in order, for the free preview
    try {
      const selfPaced = p.selfPaced !== false;
      program = (await api('POST', `${OP}/programs`, { program: {
        description: { title: p.title, ...(p.description ? { details: p.description } : {}) },
        timeline: selfPaced ? { selfPaced: true } : { selfPaced: false, startDate: p.startDate, ...(p.durationInDays ? { durationInDays: p.durationInDays } : {}) },
        restrictions: { accessType: p.accessType || 'PUBLIC',
          ...(p.resolveStepsInOrder != null ? { resolveStepsInOrder: p.resolveStepsInOrder } : {}),
          ...(p.hideFutureSteps != null ? { hideFutureSteps: p.hideFutureSteps } : {}) },
        ...(p.slug ? { seo: { slug: p.slug } } : {}) } })).program;
      for (const s of p.sections || []) {
        const section = (await api('POST', `${OP}/sections`, { section: { programId: program.id,
          description: { title: s.title }, delayInDays: s.delayInDays || 0 } })).section;
        for (const st of s.steps || []) {
          let videoId = st.videoMediaId || null;
          if (!videoId && st.videoUrl) {
            try {
              videoId = (await api('POST', '/site-media/v1/files/import', { mimeType: 'video/mp4',
                displayName: `${st.title}.mp4`, private: false, url: st.videoUrl })).file.id;
            } catch (e) { failed.push({ step: st.title, video: String(e.message).slice(0, 200) }); }
          }
          let quizId = null;
          const quiz = st.quiz || {};
          // The step's kind, as the seed reads it: `type` when set, else a quiz, else a video, else an article.
          const wanted = st.type || (st.quiz ? 'QUIZ' : st.videoUrl || st.videoMediaId ? 'VIDEO' : 'ARTICLE');
          if (wanted === 'QUIZ') {
            // A quiz definition first (Quiz API v1), then the step that points to it. Questions as in
            // seed/SEED.md: options + an answer = single choice, options + an answer list = multiple
            // choice, an answer alone = short text, neither = long text.
            const kind = (q) => q.options ? (Array.isArray(q.answer) ? { multiChoice: { options: q.options, rightAnswer: q.answer } }
              : { singleChoice: { options: q.options, ...(q.answer != null ? { rightAnswer: q.answer } : {}) } })
              : q.answer != null && q.answer !== '' ? { shortText: { rightAnswer: String(q.answer) } } : { longText: {} };
            try {
              quizId = (await api('POST', '/online-programs/v1/quizzes', { quiz: {
                settings: { title: st.title, ...(quiz.passingGrade != null ? { passingGrade: quiz.passingGrade } : {}),
                  ...(quiz.attempts != null ? { attempts: quiz.attempts } : {}) },
                fields: (quiz.questions || []).map((q, i) => ({ id: crypto.randomUUID(), target: `q${i + 1}`, question: q.question, ...kind(q) })) } })).quiz.id;
            } catch (e) {
              // Skip only a refused quiz (also the answer on a site without the Quizzes app, or the
              // site's quiz limit); any other failure stops this program before its publish.
              if (!/INVALID_QUIZ|QUIZ_SITE_LIMIT_REACHED/.test(String(e.message))) throw e;
              failed.push({ step: st.title, quiz: String(e.message).slice(0, 200) }); continue;
            }
          }
          const type = wanted === 'QUIZ' ? 'QUIZ' : wanted === 'VIDEO' && videoId ? 'VIDEO' : 'ARTICLE';
          try {
            const step = (await api('POST', `${OP}/steps`, { step: { sectionId: section.id, stepType: type,
              description: { title: st.title, ...(st.paragraphs && st.paragraphs.length ? { details: ricos(st.paragraphs) } : {}) },
              ...(type === 'VIDEO' ? { videoOptions: { video: { id: videoId } } } : {}),
              ...(type === 'QUIZ' ? { quizOptions: { id: quizId, ...(quiz.passingGrade != null ? { passingGrade: quiz.passingGrade } : {}) } } : {}) } })).step;
            steps.push({ sectionId: section.id, stepId: step.id });
          } catch (e) {
            // A quiz step Wix refuses (the site's quiz limit) is skipped like a refused quiz.
            if (type !== 'QUIZ' || !/INVALID_QUIZ|QUIZ_SITE_LIMIT_REACHED/.test(String(e.message))) throw e;
            failed.push({ step: st.title, quiz: String(e.message).slice(0, 200) });
          }
        }
      }
      made.push({ title: p.title, id: program.id, plans: p.planIds || [] });
      if (p.freePreviewSteps) {
        if (!(p.planIds || []).length || p.selfPaced === false) failed.push({ title: p.title, freePreview: 'it needs planIds and a self-paced program' });
        else previews.set(program.id, { n: p.freePreviewSteps, steps });
      }
    } catch (e) {
      // Created but not finished: it stays a draft, named with its id so the user can finish it in
      // the dashboard. A rerun leaves the title alone.
      if (program) made.push({ title: p.title, id: program.id, plans: [], incomplete: true });
      failed.push({ title: p.title, ...(program ? { id: program.id, incomplete: true } : {}), error: String(e.message).slice(0, 300) });
    }
  }

  // Sold through a plan: the plan's program definition → a pool definition with Online Programs as
  // the provider → one item per program. Before the publish.
  const namespace = '@wix/pricing-plans';
  const itemSets = new Map(); // plan id → the item set of its Online Programs pool: one pool per plan
  for (const m of made.filter((x) => x.id && x.plans.length)) {
    for (const planId of m.plans) {
      try {
        let def;
        for (let i = 0; i < 5 && !def; i++) {
          try {
            def = (await api('GET', '/benefit-programs/v1/program-definitions/by-namespace-and-external-id' +
              `?externalId=${planId}&namespace=${encodeURIComponent(namespace)}`)).programDefinition;
          } catch (e) { await new Promise((r) => setTimeout(r, 1000)); }
        }
        if (!itemSets.has(planId)) {
          // The plan's pool for Online Programs, when a program was connected to it before; else a new one.
          const pools = (await api('POST', '/benefit-programs/v1/pool-definitions/query', { query: {
            filter: { programDefinitionIds: { $hasSome: [def.id] } }, cursorPaging: { limit: 100 } } })).poolDefinitions || [];
          const benefit = pools.flatMap((x) => (x.details && x.details.benefits) || []).find((b) => b.providerAppId === OP_APP && b.itemSetId);
          itemSets.set(planId, benefit ? benefit.itemSetId : (await api('POST', '/benefit-programs/v1/pool-definitions', { cascade: 'IMMEDIATELY',
            poolDefinition: { namespace, displayName: 'Online Programs benefit', programDefinitionIds: [def.id],
              details: { benefits: [{ benefitKey: crypto.randomUUID(), providerAppId: OP_APP, price: '0', displayName: 'Program access' }] } } })).poolDefinition.details.benefits[0].itemSetId);
        }
        const items = await api('POST', '/benefit-programs/v1/bulk/items/create', { returnEntity: true, items: [{ namespace, category: '',
          providerAppId: OP_APP, itemSetId: itemSets.get(planId), externalId: m.id, displayName: m.title }] });
        const results = items.results || [];
        if (!results.length || !results.every((x) => x.itemMetadata && x.itemMetadata.success === true)) throw new Error('the plan item was not created');
      } catch (e) { m.unsold = true; failed.push({ title: m.title, plan: planId, error: String(e.message).slice(0, 300) }); }
    }
  }

  // A free preview ("try the first lesson free"): Freemium on a program sold through a plan (Enable
  // answers FREEMIUM_REQUIRES_PAID_ACCESS until the plan link arrives), then the paywall divider
  // (created a moment after Enable) moved after step N. Wix's default is after the first step; with
  // one step it would leave the whole program free, so that gets no preview.
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const m of made.filter((x) => previews.has(x.id) && !x.unsold && !x.incomplete)) {
    const { n, steps } = previews.get(m.id);
    try {
      if (steps.length < 2) throw new Error('it needs two steps or more');
      for (let i = 0; ; i++) {
        try { await api('POST', `${OP}/programs/${m.id}/enable-freemium`, {}); break; }
        catch (e) { if (!/FREEMIUM_REQUIRES_PAID_ACCESS/.test(String(e.message)) || i >= 9) throw e; await wait(3000); }
      }
      const free = n > 1 && n < steps.length ? n : 1;
      if (free > 1) {
        let divider = null;
        for (let i = 0; i < 10 && !divider; i++) {
          try { divider = (await api('GET', `${OP}/paywall-dividers/program-id/${m.id}`)).paywallDivider; } catch (e) { await wait(1500); }
        }
        if (!divider) throw new Error('the paywall divider was not created yet: set the free steps in the dashboard');
        const last = steps[free - 1];
        await api('POST', `${OP}/paywall-dividers/${divider.id}/move`, { revision: divider.revision,
          destination: { withinSection: { sectionId: last.sectionId, placement: 'AFTER_STEP', afterStepId: last.stepId } } });
      }
      m.freePreviewSteps = free;
    } catch (e) {
      if (steps.length >= 2) m.previewFailed = true;
      failed.push({ title: m.title, freePreview: String(e.message).slice(0, 300) });
    }
  }

  // A program whose plan connection failed stays a draft: published, any member could join free.
  // So does one whose free preview failed: set the free steps in the dashboard, then publish.
  for (const m of made.filter((x) => x.id && !x.unsold && !x.incomplete && !x.previewFailed)) {
    try {
      const pub = (await api('POST', `${OP}/programs/${m.id}/publish`, {})).program;
      m.status = pub.status;
      m.slug = pub.seo && pub.seo.slug;
    } catch (e) { failed.push({ title: m.title, publish: String(e.message).slice(0, 300) }); }
  }
  return { programs: made, failed };
}
```

A program has a `title`, a `description`, a `slug`, `selfPaced` (default) or a `startDate` with
`durationInDays`, an `accessType` (`PUBLIC` or `PRIVATE`), `resolveStepsInOrder`, `hideFutureSteps`
and `planIds`; with `planIds`, `freePreviewSteps: N` makes the first N steps a free preview for
members ("try the first lesson free"; see `seed/SEED.md`). A section has a `title` and `delayInDays`. A lesson has a `title`, `paragraphs`, and
for a video a `videoUrl` the user supplied (a public mp4) or a `videoMediaId`; without a video it
becomes an article. `type` is optional: a step with a `quiz` is a quiz, one with a video is a video. Only when the user asks for a quiz: a step
`{ title, type: 'QUIZ', quiz: { passingGrade: 70, attempts: 3, questions: [{ question, options: ['…', '…'], answer: '…' }] } }`
(the question kinds are the ones in `seed/SEED.md`). The member takes the quiz on the program page;
in an in-order program the steps after it open once it is passed. A refused quiz (`INVALID_QUIZ`, or the site's quiz limit) is skipped and listed
in `failed`; any other error stops that program before its publish: it stays a draft, listed in
`failed` with its `id` and `incomplete: true`, and a rerun leaves it alone, so give the user its
dashboard link to finish it. A plan that already has programs takes the new one into the same pool. A site that had Online Programs
before the Quizzes app became its dependency, or one made from an Online Programs template, answers
`400 INVALID_QUIZ` until the Quizzes app is installed. No one-time price: a program is sold through
a plan. The program image is the owner's, in the dashboard.

## Step 5: what the pages import

- The listing: `createProgramsStore()` in `/js/wix/programs-store.js`.
- The join panel: `createProgramStore({ programId })` in `/js/wix/program-store.js`.
- The lessons: `createParticipantStore({ program, participantId })` in `/js/wix/participant-store.js`.
- My programs: `createMyProgramsStore()` in `/js/wix/my-programs-store.js`.
- The reads: `fetchPrograms` and `fetchProgramBySlug` in `/js/wix/programs.js`.
- The session: `subscribeMember`, `getMemberState` in `/js/wix/member-store.js` (members layer).

A name that a module does not export stops the whole page. `static.md` shows how to use each one.

## Step 5: the visitor read

```javascript
async function run() {
  const clientId = '<appId from step 2>';
  const tokenRes = await fetch('https://www.wixapis.com/oauth2/token', { method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clientId, grantType: 'anonymous' }) });
  const token = (await tokenRes.json()).access_token;
  const res = await fetch('https://www.wixapis.com/online-programs/v3/programs/query', { method: 'POST',
    headers: { Authorization: token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: { filter: { status: { $eq: 'PUBLISHED' } }, paging: { limit: 20 } } }) });
  const data = await res.json();
  return { status: res.status, count: (data.programs || []).length,
    titles: (data.programs || []).map((x) => x.description && x.description.title) };
}
```

The check passes when the titles are the programs that step 4 created. Joining is not part of the
check: it needs a member and a Premium site.

## Read the site

For a site that exists (`wix-headless-kit/guides/existing-site.md`): what its online programs holds, before
the design. It makes the requests of `seed/read-site.mjs` and returns the same summary, with the
requests it made in `calls`. One `ExecuteWixAPI` function. Change only `siteId` and `limit` at
the top.

```javascript
async function run() {
  const siteId = 'META_SITE_ID';
  const limit = 12;

  const calls = [];
  const call = async ({ method = 'POST', path, body, docs }) => {
    const entry = { method, path: path.split('?')[0], docs };
    calls.push(entry);
    try {
      const res = await wix.request({ scope: 'site', siteId, method, url: 'https://www.wixapis.com' + path, body });
      entry.status = res.status;
      return res.data;
    } catch (e) {
      entry.error = String(e.message).slice(0, 200);
      throw e;
    }
  };
  const tryCall = async (opts) => { try { return await call(opts); } catch (e) { return null; } };
  const installed = async (appId) => {
    const r = await tryCall({ method: 'GET', path: '/apps-installer-service/v1/app-instances' });
    return r ? (r.appInstances ?? []).some((a) => a.appDefId === appId || a.appId === appId) : null;
  };
  const api = { call, tryCall, installed };

  // From here to the end of `read`: seed/read-site.mjs, as it is written there.
  const ONLINE_PROGRAMS_APP_ID = "2936472a-a1ed-4ae5-9f71-614313a9f4e7";
  const D = "https://dev.wix.com/docs/api-reference/business-solutions/online-programs";
  const read = async (api, { limit }) => {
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
  };

  const out = { installed: await installed(ONLINE_PROGRAMS_APP_ID) };
  if (out.installed === false) return { ...out, scope: 'the app is not installed on this site: nothing to read', calls };
  try {
    Object.assign(out, await read(api, { limit }));
  } catch (e) {
    out.error = String(e.message).slice(0, 300);
  }
  return { ...out, calls };
}
```

A list here is one page, and a count is the whole site. The pages read everything live, so this
is for the design: how much there is and what it is like.
