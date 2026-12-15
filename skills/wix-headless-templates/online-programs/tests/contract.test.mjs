// Local contracts for online programs; no Wix requests. Node >=22.15:
//   node --experimental-strip-types --test skills/wix-headless-templates/online-programs/tests/*.test.mjs
// It runs the cores (the join states, the lock rules, the step body and video, the listing filter),
// the REST twin over an in-memory client (the paths and bodies it sends, the error codes it maps),
// and the stores over the REST twin — the static stack's wiring — on the source tree and on the
// composed project/ (the cores and stores there must be the same files). Ids are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';

const FAKE_CLIENT = new URL('./fake-rest-client.mjs', import.meta.url).href;
const SHARED_APP = new URL('../../shared/app/', import.meta.url).href;
const SHARED_REST = new URL('../../shared/rest/', import.meta.url).href;
const OP_APP = new URL('../app/', import.meta.url).href;
const PROJECT_SRC = new URL('../project/src/', import.meta.url).href;
const REST = new URL('../rest/', import.meta.url).href;

// The template imports siblings without an extension (bundler style): resolve them to .ts — a file
// deploy merges in from shared/app/ (rich-content) lives there in the source tree. A store's
// transport (./programs, ./participation) is the REST twin, as on the static stack; the REST twin's
// siblings are .js (browser style) and its HTTP client is the fake.
registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? '';
    if (specifier.endsWith('/shared/rest/client.js')) return { url: FAKE_CLIENT, shortCircuit: true };
    if (/-store\.ts$/.test(parent) && (specifier === './programs' || specifier === './participation')) {
      return { url: `${REST}${specifier.slice(2)}.ts`, shortCircuit: true };
    }
    if (/^\.\.?\/.*\.js$/.test(specifier) && (parent.startsWith(REST) || parent.startsWith(SHARED_REST))) {
      return next(new URL(specifier.replace(/\.js$/, '.ts'), parent).href, context);
    }
    if (/^\.\.?\//.test(specifier) && !/\.[cm]?[jt]s$/.test(specifier)) {
      const url = new URL(`${specifier}.ts`, parent).href;
      try {
        return next(url, context);
      } catch {
        if (url.startsWith(OP_APP)) return next(SHARED_APP + url.slice(OP_APP.length), context);
        throw new Error(`unresolved ${specifier} from ${parent}`);
      }
    }
    return next(specifier, context);
  },
});

const fake = await import(FAKE_CLIENT);
const settled = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
const ROOTS = { source: '../app/wix/online-programs/' };
if (existsSync(new URL('../project/src/wix/online-programs/', import.meta.url))) ROOTS.project = '../project/src/wix/online-programs/';
const load = async (root) => ({
  programsCore: await import(new URL(`${root}programs-core.ts`, import.meta.url).href),
  core: await import(new URL(`${root}participation-core.ts`, import.meta.url).href),
  programStore: await import(new URL(`${root}program-store.ts`, import.meta.url).href),
  participantStore: await import(new URL(`${root}participant-store.ts`, import.meta.url).href),
  programsStore: await import(new URL(`${root}programs-store.ts`, import.meta.url).href),
  quizCore: await import(new URL(`${root}quiz-core.ts`, import.meta.url).href),
  quizStore: await import(new URL(`${root}quiz-store.ts`, import.meta.url).href),
  previewStore: await import(new URL(`${root}preview-store.ts`, import.meta.url).href),
});
const rest = {
  programs: await import(`${REST}programs.ts`),
  participation: await import(`${REST}participation.ts`),
};

const P = '11111111-1111-4111-8111-111111111111';
const S1 = '22222222-2222-4222-8222-222222222221';
const S2 = '22222222-2222-4222-8222-222222222222';
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const B = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const C = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
const PART = '33333333-3333-4333-8333-333333333333';
const PLAN = '44444444-4444-4444-8444-444444444444';
const notFound = () => { throw new fake.WixApiError('not found', 404, 'NOT_FOUND'); };

/** A REST program as Get Program returns it. */
const rawProgram = (over = {}) => ({
  id: P, status: 'PUBLISHED',
  description: { title: 'Yoga Foundations', details: 'Eight weeks.', image: { id: 'abc_123~mv2.jpg', url: 'https://static.wixstatic.com/media/abc_123~mv2.jpg' } },
  timeline: { selfPaced: true }, restrictions: { accessType: 'PUBLIC' }, seo: { slug: 'yoga' },
  contentSummary: { stepCount: 3, sectionCount: 2 }, ...over,
});
const outline = (delay2 = 7) => [
  { id: S1, title: 'Week 1', delayInDays: 0, steps: [{ id: A, sectionId: S1, title: 'Welcome', type: 'ARTICLE' }, { id: B, sectionId: S1, title: 'Lesson 1', type: 'VIDEO' }] },
  { id: S2, title: 'Week 2', delayInDays: delay2, steps: [{ id: C, sectionId: S2, title: 'Lesson 2', type: 'ARTICLE' }] },
];
const program = (over = {}) => ({ selfPaced: true, startDate: '', resolveStepsInOrder: false, hideFutureSteps: false, sections: outline(), ...over });
const Q = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const QUIZ = '55555555-5555-4555-8555-555555555555';
const SUB = '66666666-6666-4666-8666-666666666666';
/** A quiz's form as Get Form returns it to a member: no answer key; the array order is not the display order. */
const quizForm = (extra = []) => ({
  form: {
    id: QUIZ, properties: { name: 'Week 1 check' }, namespace: 'wix.achievements.quizzes.v1.quiz',
    formFields: [
      { id: 'f3', identifier: 'QUIZ_SHORT_TEXT', fieldType: 'INPUT', hidden: false, inputOptions: { target: 'q3', required: true, inputType: 'STRING', stringOptions: { componentType: 'TEXT_INPUT', textInputOptions: { label: 'Type yes.' } } } },
      { id: 'f1', identifier: 'QUIZ_SINGLE_CHOICE', fieldType: 'INPUT', hidden: false, inputOptions: { target: 'q1', required: true, inputType: 'STRING', stringOptions: { componentType: 'RADIO_GROUP', radioGroupOptions: { label: 'Sky colour?', options: [{ label: 'Blue', value: 'Blue' }, { label: 'B) Green', value: 'B' }] } } } },
      { id: 'f2', identifier: 'QUIZ_MULTI_CHOICE', fieldType: 'INPUT', hidden: false, inputOptions: { target: 'q2', required: true, inputType: 'ARRAY', arrayOptions: { componentType: 'CHECKBOX_GROUP', checkboxGroupOptions: { label: 'Even numbers?', options: [{ label: '2', value: '2' }, { label: '3', value: '3' }, { label: '4', value: '4' }] } } } },
      { id: 'f4', identifier: 'QUIZ_LONG_TEXT', fieldType: 'INPUT', hidden: false, inputOptions: { target: 'q4', required: false, inputType: 'STRING', stringOptions: { componentType: 'TEXT_INPUT', textInputOptions: { label: 'What did you learn?' } } } },
      { id: 'sub', identifier: 'SUBMIT_BUTTON', fieldType: 'DISPLAY', hidden: false },
      ...extra,
    ],
    steps: [{ id: 'st', layout: { large: { items: [
      { fieldId: 'f4', row: 3, column: 0 }, { fieldId: 'f1', row: 0, column: 0 }, { fieldId: 'f2', row: 1, column: 0 }, { fieldId: 'f3', row: 2, column: 0 }, { fieldId: 'sub', row: 4, column: 0 },
    ] } } }],
  },
});
const access = (sections) => sections.flatMap((s) => s.steps.map((t) => `${t.title}:${t.access}${t.opensOn ? '@' + t.opensOn : ''}${t.lockReason ? '/' + t.lockReason : ''}`));

for (const [name, root] of Object.entries(ROOTS)) {
  const m = await load(root);

  test(`${name}: join states from the join application`, () => {
    const { joinStateFrom, joinErrorState } = m.core;
    assert.equal(joinStateFrom(null, false).status, 'visitor');
    assert.equal(joinStateFrom(null, true).status, 'can-join');
    assert.deepEqual(
      [['APPROVED', 'NO_PAYMENT_REQUIRED'], ['APPROVED', 'PAYMENT_SUCCESSFUL'], ['APPROVED', 'PAYMENT_PENDING'], ['APPROVAL_PENDING', 'NO_PAYMENT_REQUIRED'], ['INVITED', 'NO_PAYMENT_REQUIRED'], ['DECLINED', 'NO_PAYMENT_REQUIRED']]
        .map(([status, paymentStatus]) => joinStateFrom({ id: PART, status, paymentStatus }, true).status),
      ['joined', 'joined', 'checkout', 'awaiting-approval', 'invite-only', 'declined'],
    );
    assert.equal(joinStateFrom({ id: 'app-1', participantId: PART, status: 'APPROVED', paymentStatus: 'NO_PAYMENT_REQUIRED' }, true).participantId, PART);
    assert.equal(joinErrorState('PREMIUM_PLAN_REQUIRED').status, 'unavailable');
    assert.equal(joinErrorState('NO_PAID_PLAN_CONNECTED').status, 'not-for-sale');
    assert.equal(joinErrorState('SOMETHING_ELSE'), null);
  });

  test(`${name}: lock rules — self-paced delay, scheduled start, in order, hidden`, () => {
    const { participantSections, canOpen } = m.core;
    const day0 = participantSections({ program: program(), startDay: '2027-01-01', completedStepIds: [A], todayDay: '2027-01-03' });
    assert.deepEqual(access(day0), ['Welcome:completed', 'Lesson 1:available', 'Lesson 2:locked@2027-01-08/date']);
    assert.equal(canOpen(day0, C), false);
    assert.equal(canOpen(day0, B), true);
    const week2 = participantSections({ program: program(), startDay: '2027-01-01', completedStepIds: [], todayDay: '2027-01-08' });
    assert.deepEqual(access(week2), ['Welcome:available', 'Lesson 1:available', 'Lesson 2:available']);
    const inOrder = participantSections({ program: program({ resolveStepsInOrder: true }), startDay: '2027-01-01', completedStepIds: [A], todayDay: '2027-01-20' });
    assert.deepEqual(access(inOrder), ['Welcome:completed', 'Lesson 1:available', 'Lesson 2:locked/order']);
    const hiddenOrder = participantSections({ program: program({ resolveStepsInOrder: true, hideFutureSteps: true }), startDay: '2027-01-01', completedStepIds: [], todayDay: '2027-01-20' });
    assert.deepEqual(access(hiddenOrder), ['Welcome:available', 'Lesson 1:hidden/order', 'Lesson 2:hidden/order']);
    const scheduled = participantSections({ program: program({ selfPaced: false, startDate: '2027-02-01', hideFutureSteps: true }), startDay: '', completedStepIds: [], todayDay: '2027-02-03' });
    assert.deepEqual(access(scheduled), ['Welcome:available', 'Lesson 1:available', 'Lesson 2:hidden@2027-02-08/date']);
    // Both restrictions apply in both modes: hidden date locks when self-paced, step order when scheduled.
    const selfHidden = participantSections({ program: program({ hideFutureSteps: true }), startDay: '2027-01-01', completedStepIds: [], todayDay: '2027-01-03' });
    assert.deepEqual(access(selfHidden), ['Welcome:available', 'Lesson 1:available', 'Lesson 2:hidden@2027-01-08/date']);
    const scheduledOrder = participantSections({ program: program({ selfPaced: false, startDate: '2027-02-01', resolveStepsInOrder: true }), startDay: '', completedStepIds: [], todayDay: '2027-02-10' });
    assert.deepEqual(access(scheduledOrder), ['Welcome:available', 'Lesson 1:locked/order', 'Lesson 2:locked/order']);
  });

  test(`${name}: "today" is the day in the participant's time zone`, () => {
    const { today, participantStartDay, participantTimeZone } = m.core;
    const lateEvening = new Date('2027-01-08T03:30:00Z'); // still Jan 7 in New York
    assert.equal(today(lateEvening), '2027-01-08');
    assert.equal(today(lateEvening, 'America/New_York'), '2027-01-07');
    assert.equal(today(lateEvening, 'Not/AZone'), '2027-01-08');
    assert.equal(participantTimeZone({ enrollmentInfo: { timeZone: 'America/New_York' } }), 'America/New_York');
    assert.equal(participantStartDay({ createdDate: '2027-01-08T03:30:00Z', enrollmentInfo: { timeZone: 'America/New_York' } }), '2027-01-07');
  });

  test(`${name}: a suspended application offers the plan checkout again, never a new Join`, () => {
    const { joinStateFrom } = m.core;
    const again = joinStateFrom({ id: 'app-1', status: 'SUSPENDED', paymentStatus: 'PAYMENT_SUCCESSFUL', paymentInfo: { paidPlanIds: [PLAN] } }, true);
    assert.equal(again.status, 'checkout');
    assert.deepEqual(again.planIds, [PLAN]);
    assert.equal(joinStateFrom({ id: 'app-1', status: 'SUSPENDED', paymentStatus: 'PAYMENT_SUCCESSFUL' }, true).status, 'unavailable');
  });

  test(`${name}: step body, video URL, progress, completed ids`, () => {
    const { toStepContent, stepVideoUrl, toProgress, completedIds, participantStartDay } = m.core;
    const details = JSON.stringify({ nodes: [{ type: 'PARAGRAPH', id: 'p', nodes: [{ type: 'TEXT', id: '', nodes: [], textData: { text: 'Breathe <in>', decorations: [] } }] }] });
    const c = toStepContent({ id: A, stepType: 'ARTICLE', description: { title: 'Welcome', details } }, (v) => String(v));
    assert.match(c.html, /<p[^>]*>Breathe &lt;in&gt;<\/p>/);
    assert.equal(c.text.trim(), 'Breathe <in>');
    assert.equal(toStepContent({ id: A, description: { title: 'T' } }, String).html, '');
    // Get Step stores only the media id: the URL is the Media Manager file URL.
    assert.equal(stepVideoUrl({ videoOptions: { video: { id: 'abc123_0123456789abcdef', url: '', resolutions: [] } } }), 'https://video.wixstatic.com/video/abc123_0123456789abcdef/file');
    assert.equal(stepVideoUrl({ videoOptions: { video: { id: 'x', url: 'https://cdn.example/v.mp4' } } }), 'https://cdn.example/v.mp4');
    assert.equal(stepVideoUrl({ videoOptions: { wixVideo: { id: 'v1', paid: false } } }), '');
    assert.equal(stepVideoUrl({ videoOptions: { video: { id: 'not a media id' } } }), '');
    assert.deepEqual(toProgress({ progress: { totalStepsCompleted: 3, totalStepsAvailable: 4, completionPercentage: 75 }, progressStatus: 'IN_PROGRESS' }),
      { completed: 3, available: 4, percent: 75, status: 'IN_PROGRESS' });
    assert.deepEqual(completedIds([{ programStepId: A, status: 'COMPLETED' }, { programStepId: B, status: 'PENDING' }]), [A]);
    assert.equal(participantStartDay({ enrollmentInfo: { startDate: '2027-01-05' } }), '2027-01-05');
    assert.equal(participantStartDay({ createdDate: '2027-01-06T10:00:00Z' }), '2027-01-06');
  });

  test(`${name}: listing keeps published, not secret; slug falls back to the id`, () => {
    const { toSummaries, toSummary } = m.programsCore;
    const img = (v, w, h) => `${v}|${w}x${h}`;
    const out = toSummaries([rawProgram(), rawProgram({ id: 'd', status: 'DRAFT' }), rawProgram({ id: 's', restrictions: { accessType: 'SECRET' } })], img);
    assert.deepEqual(out.map((p) => p.id), [P]);
    assert.equal(out[0].slug, 'yoga');
    assert.equal(out[0].startLabel, 'Start any time');
    assert.match(out[0].imageUrl, /^https:\/\/static\.wixstatic\.com\/.*\|1200x675$/);
    assert.equal(toSummary(rawProgram({ seo: {} }), img).slug, P);
    assert.equal(toSummary(rawProgram({ price: { value: '49', currency: 'USD' } }), img, { locale: 'en-US' }).price, '$49.00');
  });

  test(`${name}: stores over the REST twin — visitor makes no call, member joins, locked step refused`, async () => {
    // visitor
    fake.respond(() => { throw new Error('a visitor made a call'); });
    const visitor = m.programStore.createProgramStore({ programId: P });
    visitor.check({ loggedIn: false, loading: false });
    await settled();
    assert.equal(visitor.getState().join.status, 'visitor');
    assert.equal(fake.requests.length, 0);

    // member: no application yet → can-join → join → joined
    fake.respond((method, path) => {
      if (path === `/online-programs/participants/v3/join-applications/current/${P}`) return notFound();
      if (method === 'POST' && path === '/online-programs/participants/v3/join-applications') return { joinApplication: { id: 'app-1', participantId: PART, programId: P, status: 'APPROVED', paymentStatus: 'NO_PAYMENT_REQUIRED' } };
      throw new Error(`unexpected ${method} ${path}`);
    });
    const page = m.programStore.createProgramStore({ programId: P });
    page.check({ loggedIn: true, loading: false });
    await settled();
    assert.equal(page.getState().join.status, 'can-join');
    await page.join();
    assert.equal(page.getState().join.status, 'joined');
    assert.equal(page.getState().join.participantId, PART);
    assert.deepEqual(fake.requests.at(-1).body, { joinApplication: { programId: P } });

    // participant: week 2 locked; open/complete refuse it; complete week 1 step
    fake.respond((method, path, body, query) => {
      if (path === `/online-programs/v3/participants/${PART}`) return { participant: { id: PART, enrollmentInfo: { startDate: new Date().toISOString().slice(0, 10) }, progress: { totalStepsCompleted: 0, totalStepsAvailable: 3, completionPercentage: 0 } } };
      if (path === '/online-programs/participants/v3/resolved-steps/query') return { resolvedSteps: [] };
      if (path === `/online-programs/v3/steps/${A}`) return { step: { id: A, stepType: 'ARTICLE', description: { title: 'Welcome', details: JSON.stringify({ nodes: [] }) } } };
      if (path.startsWith(`/online-programs/participants/v3/resolved-steps/upsert/participant/${PART}/step/`)) return { resolvedStep: { status: 'COMPLETED' } };
      throw new Error(`unexpected ${method} ${path}`);
    });
    const lessons = m.participantStore.createParticipantStore({ program: program(), participantId: PART, progressDelayMs: 1 });
    lessons.start();
    await settled();
    assert.deepEqual(access(lessons.getState().sections).map((x) => x.split(':')[1].split('@')[0]), ['available', 'available', 'locked']);
    assert.equal(await lessons.open(C), false);
    assert.equal(await lessons.complete(C), false);
    assert.equal(fake.requests.some((r) => r.path.includes(C)), false);
    assert.equal(await lessons.open(A), true);
    assert.equal(fake.requests.at(-1).query.descriptionFieldSet, 'EXTENDED');
    assert.equal(await lessons.complete(A), true);
    assert.deepEqual(fake.requests.find((r) => r.path.includes('/upsert/')).body, { resolvedStep: { participantId: PART, programStepId: A } });
    assert.equal(lessons.getState().sections[0].steps[0].access, 'completed');
    lessons.stop();
  });

  test(`${name}: program store — a member read that lands after sign-out is dropped; a same-state refresh settles`, async () => {
    let release;
    fake.respond((method, path) => {
      if (path === `/online-programs/participants/v3/join-applications/current/${P}`) {
        return new Promise((r) => { release = () => r({ joinApplication: { id: 'app-1', participantId: PART, status: 'APPROVED', paymentStatus: 'NO_PAYMENT_REQUIRED' } }); });
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
    const s = m.programStore.createProgramStore({ programId: P });
    s.check({ loggedIn: true, loading: false });
    await settled();
    s.check({ loggedIn: false, loading: false });
    await settled();
    assert.equal(s.getState().join.status, 'visitor');
    release();
    await settled();
    assert.equal(s.getState().join.status, 'visitor');

    s.check({ loggedIn: false, loading: true });
    assert.equal(s.getState().loading, true);
    s.check({ loggedIn: false, loading: false });
    assert.equal(s.getState().loading, false);
    assert.equal(s.getState().join.status, 'visitor');
  });

  test(`${name}: a canceled plan payment offers the checkout again`, () => {
    const j = m.core.joinStateFrom({ id: 'app-1', status: 'APPROVED', paymentStatus: 'PAYMENT_CANCELED', paymentInfo: { paidPlanIds: [PLAN] } }, true);
    assert.equal(j.status, 'checkout');
    assert.deepEqual(j.planIds, [PLAN]);
  });

  test(`${name}: a quiz from its form — display order, kinds, submitted values; another kind is not supported`, () => {
    const { toQuiz, missingAnswers, quizSubmissionBody, toQuizResult } = m.quizCore;
    assert.equal(m.core.toStepContent({ id: Q, stepType: 'QUIZ', quizOptions: { id: QUIZ }, description: { title: 'Quiz' } }, String).quizId, QUIZ);
    assert.equal(m.core.toStepContent({ _id: Q, stepType: 'QUIZ', quizOptions: { _id: QUIZ } }, String).quizId, QUIZ); // the SDK's shape
    assert.equal(m.core.toStepContent({ id: A, stepType: 'ARTICLE', quizOptions: { id: QUIZ } }, String).quizId, '');
    const quiz = toQuiz(quizForm().form);
    assert.equal(quiz.id, QUIZ);
    assert.equal(quiz.title, 'Week 1 check');
    assert.equal(quiz.supported, true);
    assert.deepEqual(quiz.questions.map((q) => `${q.target}:${q.kind}:${q.question}:${q.required}`), ['q1:single:Sky colour?:true', 'q2:multi:Even numbers?:true', 'q3:short:Type yes.:true', 'q4:long:What did you learn?:false']);
    assert.deepEqual(quiz.questions[0].options, [{ label: 'Blue', value: 'Blue' }, { label: 'B) Green', value: 'B' }]);
    assert.equal(toQuiz(quizForm([{ id: 'f5', identifier: 'QUIZ_NUMBER', fieldType: 'INPUT', inputOptions: { target: 'q5', inputType: 'NUMBER', numberOptions: { label: 'How many?' } } }]).form).supported, false);
    assert.equal(toQuiz({ id: QUIZ, formFields: [] }).supported, false);
    // a form with only a small layout keeps its order
    const small = quizForm().form;
    small.steps = [{ id: 'st', layout: { small: small.steps[0].layout.large } }];
    assert.deepEqual(toQuiz(small).questions.map((q) => q.target), ['q1', 'q2', 'q3', 'q4']);
    assert.deepEqual(missingAnswers(quiz, { q1: 'B', q2: [], q3: '  ' }), ['q2', 'q3']);
    assert.deepEqual(quizSubmissionBody(quiz, { q1: 'B', q2: ['2', '4'], q3: 'yes', q4: '' }), { quizSubmission: { quizId: QUIZ, answers: { q1: { value: 'B' }, q2: { value: ['2', '4'] }, q3: { value: 'yes' } } } });
    assert.deepEqual(toQuizResult({ id: SUB, evaluationStatus: 'FAILED', earnedGrade: 25, passingGrade: 75, remainingAttemptCount: 2 }), { submissionId: SUB, passed: false, earnedGrade: 25, passingGrade: 75, remainingAttempts: 2 });
    assert.deepEqual(toQuizResult({ _id: SUB, evaluationStatus: 'COMPLETED' }), { submissionId: SUB, passed: true, earnedGrade: null, passingGrade: null, remainingAttempts: null });
  });

  test(`${name}: quiz store over the REST twin — a fail shows attempts left, a pass completes the step and opens the next`, async () => {
    const quizProgram = program({ resolveStepsInOrder: true, sections: [{ id: S1, title: 'Week 1', delayInDays: 0, steps: [{ id: Q, sectionId: S1, title: 'Quiz', type: 'QUIZ' }, { id: C, sectionId: S1, title: 'Lesson 2', type: 'ARTICLE' }] }] });
    let attempt = 0;
    let saves = 0;
    let formDown = false;
    fake.respond((method, path, body) => {
      if (path === `/online-programs/v3/participants/${PART}`) return { participant: { id: PART, enrollmentInfo: { startDate: '2027-01-01' } } };
      if (path === '/online-programs/participants/v3/resolved-steps/query') return { resolvedSteps: [] };
      if (path === `/form-schema-service/v4/forms/${QUIZ}`) {
        if (formDown) throw new fake.WixApiError('unavailable', 503);
        return quizForm();
      }
      if (path === '/online-programs/v1/quiz-submissions') {
        attempt++;
        const passed = body.quizSubmission.answers.q3.value === 'yes';
        return { quizSubmission: { id: `${SUB.slice(0, -1)}${attempt}`, quizId: QUIZ, evaluationStatus: passed ? 'COMPLETED' : 'FAILED', earnedGrade: passed ? 100 : 67, passingGrade: 75, remainingAttemptCount: 3 - attempt } };
      }
      if (path === `/online-programs/participants/v3/resolved-steps/upsert/participant/${PART}/step/${Q}`) {
        if (++saves === 1) throw new fake.WixApiError('unavailable', 503);
        return { resolvedStep: { status: 'COMPLETED' } };
      }
      throw new Error(`unexpected ${method} ${path}`);
    });
    const lessons = m.participantStore.createParticipantStore({ program: quizProgram, participantId: PART, todayDay: '2027-01-20', progressDelayMs: 1 });
    lessons.start();
    await settled();
    assert.deepEqual(access(lessons.getState().sections), ['Quiz:available', 'Lesson 2:locked/order']);
    const quiz = m.quizStore.createQuizStore({ quizId: QUIZ, participantId: PART, complete: (id) => lessons.complete(Q, id) });
    quiz.start();
    await settled();
    assert.equal(fake.requests.at(-1).method, 'GET');
    assert.equal(quiz.getState().quiz.questions.length, 4);
    // a required question left empty: no attempt is used
    quiz.setAnswer('q1', 'Blue');
    assert.equal(await quiz.submit(), false);
    assert.equal(quiz.getState().error, 'Answer every question.');
    assert.equal(attempt, 0);
    // a fail: the grade and the attempts left; the step stays open, nothing is saved
    quiz.setAnswer('q2', ['2', '4']);
    quiz.setAnswer('q3', 'no');
    assert.equal(await quiz.submit(), false);
    assert.deepEqual(quiz.getState().result, { submissionId: `${SUB.slice(0, -1)}1`, passed: false, earnedGrade: 67, passingGrade: 75, remainingAttempts: 2 });
    assert.equal(saves, 0);
    // a pass whose save fails: the next submit retries only the save, with the same submission
    quiz.setAnswer('q3', 'yes');
    assert.equal(await quiz.submit(), false);
    assert.equal(quiz.getState().result.passed, true);
    assert.match(quiz.getState().error, /wasn't saved/);
    // the member opens another step and comes back: a new store keeps the pass and saves it, no new
    // attempt — even when the questions don't load; another member's store does not get it
    quiz.stop();
    const other = m.quizStore.createQuizStore({ quizId: QUIZ, participantId: 'someone-else', complete: async () => true });
    other.start();
    await settled();
    assert.equal(other.getState().result, null);
    other.stop();
    formDown = true;
    const back = m.quizStore.createQuizStore({ quizId: QUIZ, participantId: PART, complete: (id) => lessons.complete(Q, id) });
    back.start();
    await settled();
    assert.equal(back.getState().quiz.supported, false);
    assert.equal(back.getState().result.passed, true);
    assert.match(back.getState().error, /wasn't saved/);
    assert.equal(await back.submit(), true);
    assert.equal(attempt, 2);
    assert.deepEqual(fake.requests.at(-1).body, { resolvedStep: { participantId: PART, programStepId: Q, quizSubmissionId: `${SUB.slice(0, -1)}2` } });
    assert.equal(back.getState().completed, true);
    assert.deepEqual(access(lessons.getState().sections), ['Quiz:completed', 'Lesson 2:available']);
    back.stop();
    // once saved, the pass is forgotten
    const later = m.quizStore.createQuizStore({ quizId: QUIZ, participantId: PART, complete: async () => true });
    later.start();
    await settled();
    assert.equal(later.getState().result, null);
    later.stop();
    lessons.stop();
  });

  test(`${name}: quiz store — no attempts left is a state; a quiz Wix grades FAILED does not complete the step`, async () => {
    fake.respond((method, path) => {
      if (path === `/form-schema-service/v4/forms/${QUIZ}`) return quizForm();
      if (path === '/online-programs/v1/quiz-submissions') throw new fake.WixApiError('Attempts limit exceeded', 428, 'ATTEMPTS_LIMIT_EXCEEDED');
      throw new Error(`unexpected ${method} ${path}`);
    });
    const quiz = m.quizStore.createQuizStore({ quizId: QUIZ, complete: async () => { throw new Error('no save on a refused attempt'); } });
    quiz.start();
    await settled();
    for (const [t, v] of [['q1', 'Blue'], ['q2', ['2']], ['q3', 'yes']]) quiz.setAnswer(t, v);
    assert.equal(await quiz.submit(), false);
    assert.equal(quiz.getState().noAttemptsLeft, true);
    assert.equal(quiz.getState().error, null);
    assert.equal(await quiz.submit(), false);
    assert.equal(fake.requests.filter((r) => r.path === '/online-programs/v1/quiz-submissions').length, 1);
    quiz.stop();

    fake.respond((method, path) => {
      if (path === `/online-programs/v3/participants/${PART}`) return { participant: { id: PART, enrollmentInfo: { startDate: '2027-01-01' } } };
      if (path === '/online-programs/participants/v3/resolved-steps/query') return { resolvedSteps: [] };
      if (path.includes('/resolved-steps/upsert/')) return { resolvedStep: { status: 'FAILED' } };
      throw new Error(`unexpected ${method} ${path}`);
    });
    const lessons = m.participantStore.createParticipantStore({ program: program(), participantId: PART, todayDay: '2027-01-20' });
    lessons.start();
    await settled();
    assert.equal(await lessons.complete(A, SUB), false);
    assert.equal(lessons.getState().sections[0].steps[0].access, 'available');
    lessons.stop();

    // the member leaves the quiz while Wix grades a pass: the attempt is used, so the pass is still saved
    fake.respond((method, path) => {
      if (path === `/form-schema-service/v4/forms/${QUIZ}`) return quizForm();
      if (path === '/online-programs/v1/quiz-submissions') return { quizSubmission: { id: SUB, quizId: QUIZ, evaluationStatus: 'COMPLETED', earnedGrade: 100, passingGrade: 75, remainingAttemptCount: 1 } };
      throw new Error(`unexpected ${method} ${path}`);
    });
    const saved = [];
    const left = m.quizStore.createQuizStore({ quizId: QUIZ, complete: async (id) => { saved.push(id); return true; } });
    left.start();
    await settled();
    for (const [t, v] of [['q1', 'Blue'], ['q2', ['2', '4']], ['q3', 'yes']]) left.setAnswer(t, v);
    const pending = left.submit();
    left.stop();
    assert.equal(await pending, true);
    assert.deepEqual(saved, [SUB]);
  });

  test(`${name}: participant store — completed steps from every page; the last lesson picked stays open`, async () => {
    let slowA;
    fake.respond((method, path, body) => {
      if (path === `/online-programs/v3/participants/${PART}`) return { participant: { id: PART, enrollmentInfo: { startDate: '2027-01-01' } } };
      if (path === '/online-programs/participants/v3/resolved-steps/query') {
        // page 1 carries A and a cursor; page 2 (cursor alone, no filter) carries B
        if (body.query.cursorPaging.cursor) {
          assert.equal(body.query.filter, undefined);
          return { resolvedSteps: [{ programStepId: B, status: 'COMPLETED' }], pagingMetadata: { cursors: {} } };
        }
        return { resolvedSteps: [{ programStepId: A, status: 'COMPLETED' }], pagingMetadata: { cursors: { next: 'c2' } } };
      }
      if (path === `/online-programs/v3/steps/${A}`) return new Promise((r) => { slowA = () => r({ step: { id: A, stepType: 'ARTICLE', description: { title: 'Welcome' } } }); });
      if (path === `/online-programs/v3/steps/${B}`) return { step: { id: B, stepType: 'ARTICLE', description: { title: 'Lesson 1' } } };
      throw new Error(`unexpected ${method} ${path}`);
    });
    const lessons = m.participantStore.createParticipantStore({ program: program({ resolveStepsInOrder: true }), participantId: PART, todayDay: '2027-01-20' });
    lessons.start();
    await settled();
    assert.deepEqual(access(lessons.getState().sections), ['Welcome:completed', 'Lesson 1:completed', 'Lesson 2:available']);
    const first = lessons.open(A);
    await settled();
    assert.equal(await lessons.open(B), true);
    slowA();
    assert.equal(await first, false);
    assert.equal(lessons.getState().current.id, B);
    lessons.stop();
  });

  test(`${name}: REST twin reads every page of the member's programs`, async () => {
    const offsets = [];
    fake.respond((method, path, body) => {
      if (path === '/online-programs/v3/participants/query') {
        const offset = body.query.paging.offset ?? 0;
        offsets.push(offset);
        const rows = offset === 0 ? Array.from({ length: 50 }, (_, i) => ({ id: `pt${i}`, programId: P, enrollmentStatus: 'JOINED' })) : [{ id: 'pt50', programId: P, enrollmentStatus: 'JOINED' }];
        return { participants: rows, pagingMetadata: { hasNext: offset === 0 } };
      }
      if (path === '/online-programs/v3/programs/query') return { programs: [rawProgram()] };
      throw new Error(`unexpected ${method} ${path}`);
    });
    const mine = await rest.participation.fetchMyPrograms();
    assert.equal(mine.length, 51);
    assert.deepEqual(offsets, [0, 50]);
  });

  test(`${name}: free preview — flags from Wix; a member opens a preview step (preview started once), never a paid one`, async () => {
    assert.equal(m.programsCore.toOutlineStep({ id: A, stepType: 'ARTICLE', description: { title: 'Welcome' }, previewAvailable: true }).preview, true);
    assert.equal(m.programsCore.toOutlineStep({ id: B, stepType: 'ARTICLE', description: { title: 'Lesson 1' } }).preview, false);
    assert.equal(m.programsCore.toDetail(rawProgram({ freemiumSettings: { enabled: true } }), [], () => "").freePreview, true);
    assert.equal(m.programsCore.toDetail(rawProgram(), [], () => "").freePreview, false);
    assert.equal(m.programsCore.toDetail(rawProgram({ status: 'ENDED', freemiumSettings: { enabled: true } }), [], () => "").freePreview, false);

    const withPreview = program({ id: P });
    withPreview.sections[0].steps[0].preview = true;
    let created = 0;
    fake.respond((method, path, body) => {
      if (method === 'POST' && path === '/online-programs/participants/v3/preview-members') {
        assert.deepEqual(body, { previewMember: { programId: P } });
        created++;
        if (created === 1) throw new fake.WixApiError('exists', 409, 'ALREADY_EXISTS'); // a record from an earlier visit: ready
        throw new Error('the preview was started twice');
      }
      if (path === `/online-programs/v3/steps/${A}`) return { step: { id: A, stepType: 'ARTICLE', description: { title: 'Welcome', details: JSON.stringify({ nodes: [] }) } } };
      throw new Error(`unexpected ${method} ${path}`);
    });
    const preview = m.previewStore.createPreviewStore({ program: withPreview });
    assert.equal(await preview.open(A), false); // not started
    preview.start();
    assert.equal(await preview.open(B), false); // paid step
    assert.equal(await preview.open(C), false);
    assert.equal(fake.requests.length, 0);
    assert.equal(await preview.open(A), true);
    assert.equal(await preview.open(A), true);
    assert.equal(created, 1);
    assert.equal(preview.getState().current.id, A);
    assert.equal(preview.getState().error, null);
    preview.stop();

    // A refused start is an error state, and the next open tries again.
    fake.respond((method, path) => {
      if (path === '/online-programs/participants/v3/preview-members') throw new fake.WixApiError('premium', 428, 'PREMIUM_PLAN_REQUIRED');
      throw new Error(`unexpected ${method} ${path}`);
    });
    const refused = m.previewStore.createPreviewStore({ program: withPreview });
    refused.start();
    assert.equal(await refused.open(A), false);
    assert.match(refused.getState().error, /not open yet/);
    assert.equal(await refused.open(A), false);
    assert.equal(fake.requests.filter((r) => r.path.endsWith('/preview-members')).length, 2);
    refused.stop();

    // A participant (a plan that ended) is not in a preview: no lesson read.
    fake.respond((method, path) => {
      if (path === '/online-programs/participants/v3/preview-members') throw new fake.WixApiError('enrolled', 428, 'ALREADY_ENROLLED');
      throw new Error(`unexpected ${method} ${path}`);
    });
    const enrolled = m.previewStore.createPreviewStore({ program: withPreview });
    enrolled.start();
    assert.equal(await enrolled.open(A), false);
    assert.match(enrolled.getState().error, /Get a plan/);
    enrolled.stop();
  });

  test(`${name}: programs store renders SSR data without a call`, async () => {
    fake.respond(() => { throw new Error('no call expected'); });
    const s = m.programsStore.createProgramsStore({ initialPrograms: [] });
    s.start();
    await settled();
    assert.deepEqual(s.getState(), { programs: [], error: null });
    assert.equal(fake.requests.length, 0);
  });
}

test('REST twin: program by slug, unknown slug, outline order', async () => {
  fake.respond((method, path, body, query) => {
    if (path === '/online-programs/v3/programs/resolve-slug/yoga') return { programId: P };
    if (path === '/online-programs/v3/programs/resolve-slug/nope') return notFound();
    if (path === `/online-programs/v3/programs/${P}`) return { program: rawProgram() };
    if (path === '/online-programs/v3/sections') return { sections: [{ id: S2, ordering: 2, delayInDays: 7, description: { title: 'Week 2' } }, { id: S1, ordering: 1, description: { title: 'Week 1' } }] };
    if (path === '/online-programs/v3/steps/query') {
      return { steps: body.query.filter.sectionId === S1
        ? [{ id: B, ordering: 2, stepType: 'VIDEO', description: { title: 'Lesson 1' } }, { id: A, ordering: 1, stepType: 'ARTICLE', description: { title: 'Welcome' } }]
        : [{ id: C, ordering: 1, stepType: 'QUIZ', description: { title: 'Check' } }] };
    }
    throw new Error(`unexpected ${method} ${path}`);
  });
  const d = await rest.programs.fetchProgramBySlug('yoga');
  assert.deepEqual(d.sections.map((s) => [s.title, s.delayInDays, s.steps.map((t) => `${t.title}/${t.type}`)]),
    [['Week 1', 0, ['Welcome/ARTICLE', 'Lesson 1/VIDEO']], ['Week 2', 7, ['Check/QUIZ']]]);
  assert.deepEqual(fake.requests.find((r) => r.path === '/online-programs/v3/sections').query, { programId: P });
  assert.equal(await rest.programs.fetchProgramBySlug('nope'), null);
});

test('REST twin: the listing and the outline read every page', async () => {
  // listing: offset pages until hasNext is false (or `total` is reached); SECRET ones dropped after all pages are read
  fake.respond((method, path, body) => {
    assert.equal(path, '/online-programs/v3/programs/query');
    const offset = body.query.paging.offset ?? 0;
    const id = (n) => `${P.slice(0, -1)}${n}`;
    if (offset === 0) return { programs: [rawProgram({ id: id(1) }), rawProgram({ id: id(2), restrictions: { accessType: 'SECRET' } })], pagingMetadata: { hasNext: true } };
    // no hasNext: `total` says this is the last page
    if (offset === 2) return { programs: [rawProgram({ id: id(3) })], pagingMetadata: { offset: 2, total: 3 } };
    throw new Error(`unexpected offset ${offset}`);
  });
  const list = await rest.programs.fetchPrograms({ limit: 2 });
  assert.deepEqual(list.map((p) => p.id.slice(-1)), ['1', '3']);
  assert.deepEqual(fake.requests.map((r) => r.body.query.paging), [{ limit: 2 }, { limit: 2, offset: 2 }]);

  // outline: a section past one page; the next page sends the cursor alone
  fake.respond((method, path, body, query) => {
    if (path === `/online-programs/v3/programs/${P}`) return { program: rawProgram() };
    if (path === '/online-programs/v3/sections') return { sections: [{ id: S1, ordering: 1, description: { title: 'Days' } }] };
    if (path === '/online-programs/v3/steps/query') {
      if (body.query.cursorPaging.cursor === 'n1') {
        assert.deepEqual(body.query, { cursorPaging: { limit: 100, cursor: 'n1' } });
        return { steps: [{ id: B, ordering: 2, stepType: 'ARTICLE', description: { title: 'Day 101' } }], pagingMetadata: { cursors: {} } };
      }
      assert.equal(body.query.filter.sectionId, S1);
      return { steps: [{ id: A, ordering: 1, stepType: 'ARTICLE', description: { title: 'Day 1' } }], pagingMetadata: { cursors: { next: 'n1' } } };
    }
    throw new Error(`unexpected ${method} ${path}`);
  });
  const d = await rest.programs.fetchProgramById(P);
  assert.deepEqual(d.sections[0].steps.map((t) => t.title), ['Day 1', 'Day 101']);
});

test('REST twin: a free-preview outline asks for the preview flag on every page, and reads without it when refused', async () => {
  const steps = (body) => {
    if (body.query.cursorPaging.cursor === 'n1') return { steps: [{ id: B, ordering: 2, stepType: 'ARTICLE', description: { title: 'Paid' } }], pagingMetadata: { cursors: {} } };
    return { steps: [{ id: A, ordering: 1, stepType: 'ARTICLE', description: { title: 'Free' }, ...(body.fields ? { previewAvailable: true } : {}) }], pagingMetadata: { cursors: { next: 'n1' } } };
  };
  const site = (freemium, refuse = false) => (method, path, body) => {
    if (path === `/online-programs/v3/programs/${P}`) return { program: rawProgram(freemium ? { freemiumSettings: { enabled: true } } : {}) };
    if (path === '/online-programs/v3/sections') return { sections: [{ id: S1, ordering: 1, description: { title: 'Week 1' } }] };
    if (path === '/online-programs/v3/steps/query') {
      if (refuse && body.fields) throw new fake.WixApiError('not found', 404, 'NOT_FOUND');
      return steps(body);
    }
    throw new Error(`unexpected ${method} ${path}`);
  };
  const flags = (d) => d.sections[0].steps.map((t) => `${t.title}:${t.preview}`);
  const stepQueries = () => fake.requests.filter((r) => r.path === '/online-programs/v3/steps/query').map((r) => r.body.fields ?? null);

  fake.respond(site(true));
  const d = await rest.programs.fetchProgramById(P);
  assert.equal(d.freePreview, true);
  assert.deepEqual(flags(d), ['Free:true', 'Paid:false']);
  assert.deepEqual(stepQueries(), [['PREVIEW_AVAILABLE'], ['PREVIEW_AVAILABLE']]);

  fake.respond(site(false));
  assert.deepEqual(flags(await rest.programs.fetchProgramById(P)), ['Free:false', 'Paid:false']);
  assert.deepEqual(stepQueries(), [null, null]);

  fake.respond(site(true, true));
  assert.deepEqual(flags(await rest.programs.fetchProgramById(P)), ['Free:false', 'Paid:false']);
  assert.deepEqual(stepQueries(), [['PREVIEW_AVAILABLE'], null, null]);
});

test('REST twin: listing body; join maps payment and error codes', async () => {
  fake.respond(() => ({ programs: [] }));
  await rest.programs.fetchPrograms({ limit: 12 });
  assert.deepEqual(fake.requests[0], { method: 'POST', path: '/online-programs/v3/programs/query', query: undefined,
    body: { query: { filter: { status: { $eq: 'PUBLISHED' } }, sort: [{ fieldName: 'createdDate', order: 'DESC' }], paging: { limit: 12 } } } });

  // sold through a plan: PAYMENT_PENDING → Prepare Payment PAID_PLANS → checkout with the plan
  fake.respond((method, path, body) => {
    if (path === '/online-programs/participants/v3/join-applications') return { joinApplication: { id: PART, status: 'APPROVED', paymentStatus: 'PAYMENT_PENDING' } };
    if (path === `/online-programs/participants/v3/join-applications/${PART}/prepare-payment`) {
      assert.deepEqual(body, { paymentType: 'PAID_PLANS' });
      return { joinApplication: { id: PART, status: 'APPROVED', paymentStatus: 'PAYMENT_IN_PROGRESS', paymentInfo: { paidPlanIds: [PLAN] } } };
    }
    throw new Error(`unexpected ${path}`);
  });
  const sold = await rest.participation.joinProgram(P);
  assert.equal(sold.status, 'checkout');
  assert.deepEqual(sold.planIds, [PLAN]);

  // a one-time price and no plan
  fake.respond((method, path) => {
    if (path === '/online-programs/participants/v3/join-applications') return { joinApplication: { id: PART, status: 'APPROVED', paymentStatus: 'PAYMENT_PENDING' } };
    throw new fake.WixApiError('no plan', 404, 'NO_PAID_PLAN_CONNECTED');
  });
  assert.equal((await rest.participation.joinProgram(P)).status, 'not-for-sale');

  // a site without Premium
  fake.respond(() => { throw new fake.WixApiError('premium', 428, 'PREMIUM_PLAN_REQUIRED'); });
  assert.equal((await rest.participation.joinProgram(P)).status, 'unavailable');

  // any other failure is a failure
  fake.respond(() => { throw new fake.WixApiError('boom', 500, 'INTERNAL'); });
  await assert.rejects(rest.participation.joinProgram(P));
});

test('REST twin: plan checkout is a redirect session', async () => {
  fake.respond((method, path, body) => {
    assert.equal(path, '/headless/v1/redirect-session');
    assert.deepEqual(body, { paidPlansCheckout: { planId: PLAN }, callbacks: { postFlowUrl: 'https://site.example/programs/yoga' } });
    return { redirectSession: { fullUrl: 'https://www.wix.com/checkout-example' } };
  });
  assert.equal(await rest.participation.startPlanCheckout(PLAN, { postFlowUrl: 'https://site.example/programs/yoga' }), 'https://www.wix.com/checkout-example');
  await assert.rejects(rest.participation.startPlanCheckout(''));
});

test('seed: a free preview of N steps moves the paywall divider after step N; 1 (the default) or all steps leave it', async () => {
  const { previewDestination, enableFreePreview } = await import(new URL('../seed/seed-online-programs.mjs', import.meta.url).href);
  const sections = [{ id: 'S1', stepIds: ['a', 'b'] }, { id: 'S2', stepIds: ['c', 'd'] }];
  assert.deepEqual(previewDestination(sections, 3), { withinSection: { sectionId: 'S2', placement: 'AFTER_STEP', afterStepId: 'c' } });
  assert.equal(previewDestination(sections, 1), null);
  assert.equal(previewDestination(sections, 4), null);

  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ method: init.method, path, body: init.body ? JSON.parse(init.body) : undefined });
    const ok = (data) => ({ ok: true, status: 200, json: async () => data });
    if (path.endsWith('/enable-freemium')) return ok({ program: { freemiumSettings: { enabled: true } } });
    if (path === '/online-programs/v3/paywall-dividers/program-id/P1') return ok({ paywallDivider: { id: 'DV', revision: '1' } });
    if (path === '/online-programs/v3/paywall-dividers/DV/move') return ok({});
    throw new Error(`unexpected ${path}`);
  };
  try {
    assert.equal(await enableFreePreview({ token: 't', siteId: 'site' }, { id: 'P1', sections }, 2), 2);
    assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), [
      'POST /online-programs/v3/programs/P1/enable-freemium',
      'GET /online-programs/v3/paywall-dividers/program-id/P1',
      'POST /online-programs/v3/paywall-dividers/DV/move',
    ]);
    assert.deepEqual(calls[2].body, { destination: { withinSection: { sectionId: 'S1', placement: 'AFTER_STEP', afterStepId: 'b' } }, revision: '1' });
    calls.length = 0;
    assert.equal(await enableFreePreview({ token: 't', siteId: 'site' }, { id: 'P1', sections }, 9), 1);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('seed: a local image path is used only inside the project folder', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { projectImagePath } = await import(new URL('../seed/seed-online-programs.mjs', import.meta.url).href);
  const base = mkdtempSync(join(tmpdir(), 'op-seed-'));
  const project = join(base, 'project');
  mkdirSync(join(project, 'imgs'), { recursive: true });
  writeFileSync(join(project, 'imgs', 'a.png'), 'x');
  writeFileSync(join(base, 'outside.png'), 'x');
  symlinkSync(join(base, 'outside.png'), join(project, 'imgs', 'link.png'));
  try {
    assert.ok(projectImagePath('imgs/a.png', project));
    assert.equal(projectImagePath('imgs/link.png', project), null);
    assert.equal(projectImagePath(join(base, 'outside.png'), project), null);
    assert.equal(projectImagePath('../outside.png', project), null);
    assert.equal(projectImagePath('imgs/missing.png', project), null);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('seed: a quiz becomes a Create Quiz body; invalid definitions fail before the call', async () => {
  const { buildQuiz, buildStep, stepTypeOf } = await import(new URL('../seed/seed-online-programs.mjs', import.meta.url).href);
  const q = buildQuiz('Week 2 check', { passingGrade: 70, attempts: 3, questions: [
    { question: 'Pick one', options: ['A', 'B'], answer: 'B' },
    { question: 'Pick two', options: ['A', 'B', 'C'], answer: ['A', 'C'] },
    { question: 'Name it', answer: 'Mountain' },
    { question: 'Tell us more' },
  ] });
  assert.deepEqual(q.settings, { title: 'Week 2 check', passingGrade: 70, attempts: 3 });
  assert.deepEqual(q.fields.map((f) => f.target), ['q1', 'q2', 'q3', 'q4']);
  assert.ok(q.fields.every((f) => /^[0-9a-f-]{36}$/.test(f.id)));
  assert.deepEqual(q.fields[0].singleChoice, { options: ['A', 'B'], rightAnswer: 'B' });
  assert.deepEqual(q.fields[1].multiChoice, { options: ['A', 'B', 'C'], rightAnswer: ['A', 'C'] });
  assert.deepEqual(q.fields[2].shortText, { rightAnswer: 'Mountain' });
  assert.deepEqual(q.fields[3].longText, {});
  assert.throws(() => buildQuiz('x', { questions: [] }), /at least one question/);
  assert.throws(() => buildQuiz('x', { questions: [{ question: 'q', options: ['A', 'A'] }] }), /unique/);
  assert.throws(() => buildQuiz('x', { questions: [{ question: 'q', options: ['A'], answer: 'Z' }] }), /not one of the options/);
  assert.equal(stepTypeOf({ title: 't', quiz: { questions: [] } }), 'QUIZ');
  assert.deepEqual(buildStep('SEC', { title: 'Check', type: 'QUIZ' }, null, 'QUIZ1').quizOptions, { id: 'QUIZ1' });
  assert.deepEqual(buildStep('SEC', { title: 'Check', quiz: { passingGrade: 70 } }, null, 'QUIZ1').quizOptions, { id: 'QUIZ1', passingGrade: 70 });
  assert.equal(buildStep('SEC', { title: 'Read' }, null, null).quizOptions, undefined);
});

test('seed: a failed quiz is skipped with a warning; a quiz before other in-order steps is fine', async () => {
  const { createProgram } = await import(new URL('../seed/seed-online-programs.mjs', import.meta.url).href);
  const realFetch = globalThis.fetch;
  const run = async (quizStatus, program, quizStepStatus = 200) => {
    const calls = [];
    globalThis.fetch = async (url, init) => {
      const path = new URL(url).pathname;
      const body = init.body ? JSON.parse(init.body) : {};
      calls.push({ path, body });
      const ok = (data) => ({ ok: true, status: 200, json: async () => data });
      if (path === '/online-programs/v1/quizzes') {
        if (quizStatus === 200) return ok({ quiz: { id: 'QUIZ1' } });
        return quizStatus === 400
          ? { ok: false, status: 400, json: async () => ({ details: { applicationError: { code: 'INVALID_QUIZ' } } }) }
          : { ok: false, status: quizStatus, json: async () => ({ message: 'internal' }) };
      }
      if (path.endsWith('/programs')) return ok({ program: { id: 'P1', seo: { slug: 'p' } } });
      if (path.endsWith('/sections')) return ok({ section: { id: 'S1' } });
      if (path.endsWith('/steps')) {
        return body.step.stepType === 'QUIZ' && quizStepStatus !== 200
          ? { ok: false, status: quizStepStatus, json: async () => ({ details: { applicationError: { code: 'QUIZ_SITE_LIMIT_REACHED' } } }) }
          : ok({ step: { id: `ST${calls.length}` } });
      }
      throw new Error(`unexpected ${path}`);
    };
    try {
      return { out: await createProgram({ token: 't', siteId: 'site' }, program, null), calls };
    } finally {
      globalThis.fetch = realFetch;
    }
  };
  const quizStep = { title: 'Check', type: 'QUIZ', quiz: { questions: [{ question: 'q', options: ['A', 'B'], answer: 'A' }] } };
  const program = (order) => ({ title: 'T', resolveStepsInOrder: order, sections: [{ title: 'S', steps: [quizStep, { title: 'Read', paragraphs: ['x'] }] }] });

  const failed = await run(400, program(false));
  assert.equal(failed.out.sections[0].stepIds.length, 1);
  assert.deepEqual(failed.calls.filter((c) => c.path.endsWith('/steps')).map((c) => c.body.step.stepType), ['ARTICLE']);
  assert.match(failed.out.warnings.join('\n'), /quiz "Check" skipped: .*INVALID_QUIZ.*add the quiz in the dashboard/);
  assert.equal(failed.out.incomplete, undefined);

  const made = await run(200, program(true));
  const quizBody = made.calls.find((c) => c.path === '/online-programs/v1/quizzes').body;
  assert.equal(quizBody.quiz.settings.title, 'Check');
  const steps = made.calls.filter((c) => c.path.endsWith('/steps')).map((c) => c.body.step);
  assert.deepEqual(steps.map((s) => [s.stepType, s.quizOptions?.id]), [['QUIZ', 'QUIZ1'], ['ARTICLE', undefined]]);
  assert.equal(made.out.warnings.length, 0);

  // Not a quiz refusal (a 5xx): thrown, so the program stays an incomplete draft.
  await assert.rejects(run(500, program(false)), (e) => e.programId === 'P1' && /-> 500/.test(e.message));
  // A definition the seed rejects itself is skipped like INVALID_QUIZ, with no call to Wix.
  const local = await run(200, { title: 'T', sections: [{ title: 'S', steps: [{ title: 'Bad', type: 'QUIZ', quiz: { questions: [] } }] }] });
  assert.match(local.out.warnings.join('\n'), /quiz "Bad" skipped: a quiz needs at least one question/);
  assert.equal(local.calls.some((c) => c.path === '/online-programs/v1/quizzes'), false);

  const refused = await run(200, program(false), 428);
  assert.equal(refused.out.sections[0].stepIds.length, 1);
  assert.match(refused.out.warnings.join('\n'), /quiz "Check" skipped: its step was refused .*QUIZ_SITE_LIMIT_REACHED.*quiz QUIZ1 is not attached/);
  assert.equal(refused.out.incomplete, undefined);

  const last = await run(200, { title: 'T', resolveStepsInOrder: true, sections: [{ title: 'S', steps: [{ title: 'Read' }, quizStep] }] });
  assert.equal(last.out.warnings.length, 0);
});

// The seed and the api-run.md script against a stub of the site: the same rules in both.
const OP_APP_ID = '2936472a-a1ed-4ae5-9f71-614313a9f4e7';
function siteStub({ titles = [], pageSize = 2, pools = [], failStep = null, total = false } = {}) {
  const calls = [];
  let n = 0;
  const answer = (method, path, body = {}) => {
    calls.push({ method, path, body });
    if (path.endsWith('/app-instance/install')) return {};
    if (path.endsWith('/programs/query')) {
      const offset = body.query?.paging?.offset ?? 0;
      const page = titles.slice(offset, offset + pageSize);
      return { programs: page.map((t, i) => ({ id: `E${offset + i}`, description: { title: t } })), pagingMetadata: total ? { total: titles.length } : { hasNext: offset + pageSize < titles.length } };
    }
    if (path.endsWith('/v3/programs')) return { program: { id: `P${++n}`, seo: { slug: `p${n}` } } };
    if (path.endsWith('/sections')) return { section: { id: `S${++n}` } };
    if (path.endsWith('/v1/quizzes')) return { quiz: { id: `Q${++n}` } };
    if (path.endsWith('/steps')) {
      if (failStep && body.step.description.title === failStep) throw Object.assign(new Error('POST /steps -> 500: internal'), { status: 500 });
      return { step: { id: `ST${++n}` } };
    }
    if (path.includes('/program-definitions/by-namespace-and-external-id')) return { programDefinition: { id: 'DEF1' } };
    if (path.endsWith('/pool-definitions/query')) return { poolDefinitions: pools };
    if (path.endsWith('/pool-definitions')) {
      const pool = { id: `POOL${++n}`, details: { benefits: [{ providerAppId: OP_APP_ID, itemSetId: `SET${n}` }] } };
      pools.push(pool);
      return { poolDefinition: pool };
    }
    if (path.endsWith('/bulk/items/create')) return { results: body.items.map((_, i) => ({ itemMetadata: { originalIndex: i, success: true } })) };
    if (path.endsWith('/publish')) return { program: { status: 'PUBLISHED', seo: { slug: 's' } } };
    if (path.endsWith('/enable-freemium')) return { program: { freemiumSettings: { enabled: true } } };
    if (path.includes('/paywall-dividers/program-id/')) return { paywallDivider: { id: 'DV', revision: '1' } };
    if (path.endsWith('/paywall-dividers/DV/move')) return {};
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { calls, answer };
}
async function withFetch(stub, fn) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = new URL(url);
    try {
      const data = stub.answer(init.method, u.pathname + u.search, init.body ? JSON.parse(init.body) : {});
      return { ok: true, status: 200, json: async () => data };
    } catch (e) {
      if (!e.status) throw e;
      return { ok: false, status: e.status, json: async () => ({ message: e.message }) };
    }
  };
  try { return await fn(); } finally { globalThis.fetch = realFetch; }
}
// The step 4 script of api-run.md, run with the given content against the stub.
async function apiRun(stub, content) {
  const md = (await import('node:fs')).readFileSync(new URL('../api-run.md', import.meta.url), 'utf8');
  const code = md.split('```javascript')[1].split('```')[0];
  const a = code.indexOf('const content = '), b = code.indexOf('const api = ');
  assert.ok(a > 0 && b > a, 'api-run.md step 4 opens with the content');
  const realWix = globalThis.wix;
  globalThis.wix = { request: async ({ method, url, body }) => ({ data: stub.answer(method, url.replace('https://www.wixapis.com', ''), body) }) };
  try {
    return await new Function(`${code.slice(0, a)}const content = ${JSON.stringify(content)};\n${code.slice(b)}\nreturn run;`)()();
  } finally { globalThis.wix = realWix; }
}

test('seed: the same-title check reads every page; a plan with a pool takes the next program into it', async () => {
  const { existingProgramsByTitle, connectPlan } = await import(new URL('../seed/seed-online-programs.mjs', import.meta.url).href);
  const ctx = { token: 't', siteId: 'site' };
  const paged = siteStub({ titles: ['A', 'B', 'C', 'D', 'E'] });
  const byTitle = await withFetch(paged, () => existingProgramsByTitle(ctx));
  assert.deepEqual([...byTitle.keys()], ['A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(paged.calls.map((c) => c.body.query.paging.offset), [0, 2, 4]);
  // No hasNext in the answer: the total decides.
  const byTotal = siteStub({ titles: ['A', 'B', 'C'], total: true });
  assert.equal((await withFetch(byTotal, () => existingProgramsByTitle(ctx))).size, 3);

  const fresh = siteStub();
  const first = await withFetch(fresh, () => connectPlan(ctx, 'PLAN', [{ id: 'P1', title: 'One' }]));
  assert.equal(first.failed, undefined);
  assert.equal(fresh.calls.filter((c) => c.path.endsWith('/pool-definitions')).length, 1);

  const has = siteStub({ pools: [{ id: 'OTHER', details: { benefits: [{ providerAppId: 'bookings', itemSetId: 'B' }] } }, { id: 'OURS', details: { benefits: [{ providerAppId: OP_APP_ID, itemSetId: 'SET-OURS' }] } }] });
  await withFetch(has, () => connectPlan(ctx, 'PLAN', [{ id: 'P2', title: 'Two' }]));
  assert.equal(has.calls.some((c) => c.path.endsWith('/pool-definitions')), false);
  assert.equal(has.calls.find((c) => c.path.endsWith('/bulk/items/create')).body.items[0].itemSetId, 'SET-OURS');
});

test('api-run.md: a free preview of N steps on a plan-sold program; one step or no plan gets none', async () => {
  const stub = siteStub();
  // The id Wix gives each section and step, by title.
  const ids = {};
  const answer = stub.answer;
  stub.answer = (method, path, body) => {
    const r = answer(method, path, body);
    if (path.endsWith('/sections')) ids[body.section.description.title] = r.section.id;
    if (path.endsWith('/steps')) ids[body.step.description.title] = r.step.id;
    return r;
  };
  const lesson = (title) => ({ title, paragraphs: ['x'] });
  const out = await apiRun(stub, { programs: [
    { title: 'Two free', planIds: ['PLAN'], freePreviewSteps: 2, sections: [{ title: 'S1', steps: [lesson('a')] }, { title: 'S2', steps: [lesson('b'), lesson('c')] }] },
    { title: 'One step', planIds: ['PLAN'], freePreviewSteps: 1, sections: [{ title: 'S', steps: [lesson('only')] }] },
    { title: 'No plan', freePreviewSteps: 1, sections: [{ title: 'S', steps: [lesson('x1'), lesson('x2')] }] },
  ] });
  const enabled = stub.calls.filter((c) => c.path.endsWith('/enable-freemium')).map((c) => c.path.split('/')[4]);
  const two = out.programs.find((p) => p.title === 'Two free');
  assert.deepEqual(enabled, [two.id]);
  assert.equal(two.freePreviewSteps, 2);
  const move = stub.calls.find((c) => c.path.endsWith('/move'));
  // after the second step ('b', in section S2): 'a' and 'b' are free, 'c' is paid
  assert.deepEqual(move.body, { revision: '1', destination: { withinSection: { sectionId: ids.S2, placement: 'AFTER_STEP', afterStepId: ids.b } } });
  // the move comes before the publish
  assert.ok(stub.calls.indexOf(move) < stub.calls.findIndex((c) => c.path.endsWith('/publish')));
  assert.deepEqual(out.failed.filter((f) => f.freePreview).map((f) => f.title).sort(), ['No plan', 'One step']);
});

// A free preview that fails keeps the program a draft in both paths; the other programs still publish.
function failingMove(stub) {
  const answer = stub.answer;
  stub.answer = (method, path, body) => {
    if (path.endsWith('/move')) { stub.calls.push({ method, path, body }); throw Object.assign(new Error('POST /move -> 500: internal'), { status: 500 }); }
    return answer(method, path, body);
  };
  return stub;
}
const previewContent = () => {
  const lesson = (title) => ({ title, paragraphs: ['x'] });
  return { programs: [
    { title: 'Breaks', planIds: ['PLAN'], freePreviewSteps: 2, sections: [{ title: 'S', steps: [lesson('m1'), lesson('m2'), lesson('m3')] }] },
    { title: 'Sold', planIds: ['PLAN'], sections: [{ title: 'S', steps: [lesson('k1')] }] },
  ] };
};

test('seed: a failed free preview keeps the program a draft', async () => {
  const { setupOnlinePrograms } = await import(new URL('../seed/seed-online-programs.mjs', import.meta.url).href);
  const stub = failingMove(siteStub());
  const out = await withFetch(stub, () => setupOnlinePrograms({ token: 't', siteId: 'site' }, previewContent()));
  const breaks = out.created.find((p) => p.title === 'Breaks');
  assert.notEqual(breaks.status, 'PUBLISHED');
  assert.match(breaks.warnings.join('\n'), /free preview: POST .*move -> 500/);
  assert.match(breaks.warnings.join('\n'), /kept as a draft: its free preview failed/);
  assert.equal(out.created.find((p) => p.title === 'Sold').status, 'PUBLISHED');
  assert.equal(stub.calls.filter((c) => c.path.endsWith('/publish')).length, 1);
});

test('api-run.md: a failed free preview keeps the program a draft', async () => {
  const stub = failingMove(siteStub());
  const out = await apiRun(stub, previewContent());
  const breaks = out.programs.find((p) => p.title === 'Breaks');
  assert.equal(breaks.status, undefined);
  assert.deepEqual(out.failed.filter((f) => f.freePreview).map((f) => f.title), ['Breaks']);
  assert.equal(out.programs.find((p) => p.title === 'Sold').status, 'PUBLISHED');
  assert.equal(stub.calls.filter((c) => c.path.endsWith('/publish')).length, 1);
});

test('api-run.md: every page of titles, the step kind inferred, one pool per plan, a partial draft named and left a draft', async () => {
  const stub = siteStub({ titles: ['Old 1', 'Old 2', 'Old 3'], failStep: 'Breaks' });
  const lesson = { title: 'Read', paragraphs: ['x'] };
  const out = await apiRun(stub, { programs: [
    { title: 'Old 3', sections: [] },
    { title: 'New A', planIds: ['PLAN'], sections: [{ title: 'S', steps: [lesson, { title: 'Check', quiz: { questions: [{ question: 'q', options: ['a', 'b'], answer: 'a' }] } }, { title: 'Watch', videoMediaId: 'VID' }] }] },
    { title: 'New B', planIds: ['PLAN'], sections: [{ title: 'S', steps: [lesson] }] },
    { title: 'Half', sections: [{ title: 'S', steps: [lesson, { title: 'Breaks' }] }] },
  ] });
  assert.deepEqual(stub.calls.filter((c) => c.path.endsWith('/programs/query')).map((c) => c.body.query.paging.offset), [0, 2]);
  assert.deepEqual(out.programs[0], { title: 'Old 3', skipped: 'exists' });
  const kinds = stub.calls.filter((c) => c.path.endsWith('/steps')).map((c) => c.body.step.stepType);
  assert.deepEqual(kinds.slice(0, 3), ['ARTICLE', 'QUIZ', 'VIDEO']);
  assert.equal(stub.calls.filter((c) => c.path.endsWith('/pool-definitions')).length, 1);
  const sets = stub.calls.filter((c) => c.path.endsWith('/bulk/items/create')).map((c) => c.body.items[0].itemSetId);
  assert.equal(sets.length, 2);
  assert.equal(sets[0], sets[1]);
  const half = out.programs.find((p) => p.title === 'Half');
  assert.equal(half.incomplete, true);
  assert.ok(half.id);
  assert.equal(half.status, undefined);
  assert.deepEqual(out.failed.filter((f) => f.title === 'Half').map((f) => [f.id, f.incomplete]), [[half.id, true]]);
  assert.equal(stub.calls.filter((c) => c.path.endsWith('/publish')).length, 2);
});
