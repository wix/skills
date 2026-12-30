'use strict';

// The runner deliberately owns only process supervision and presentation. Routing, receipts,
// and migration mutations remain owned by the existing skill artifacts.
const fs = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { loadArtifacts, initArtifacts, writeJsonAtomic, updateDecisionObject, transitionRun } = require('./orchestration-state.js');
const { determineNextStep } = require('./orchestration-router.js');
const { validateMigrationCompletion, loadMigrationCompletionInputs } = require('./migration-completion.js');
const { pendingUserActionGate } = require('./user-actions.js');
const { applySiteTypePair, resolveSiteTypePair } = require('./destination-choice.js');
const { normalizeTargetSiteStrategy, wixAccountRef } = require('./orchestration-decisions.js');
const { readEnvFile, upsertEnvFile } = require('./config-env.js');
const { chooseAdapter, launch, reconcileWorkers, requestCancel } = require('./agent-adapters/index.js');
const { projectProgressLog } = require('./progress-log.js');
const { stopSupervisors } = require('./detached-supervisor.js');
const { activityMark, liveToolkitJobs } = require('./background-work.js');

// How often a quiet turn asks whether any toolkit job is still alive.
const LIVE_JOB_POLL_MS = 5000;
const { DEFAULT_POLICY, detectUsageLimitEvent, mergeUsageLimit, planUsageLimitWait } = require('./agent-usage-limit.js');
const { isProcessAlive } = require('./local-state.js');
const toolkitIntegrity = require('./toolkit-integrity.js');
const { readTaskState, writeTaskState, createTaskState, selectRoute, startRoute, waitForInput, startDirectAgent, finishDirectAgent, finishWorkers, recordWorker, finishCurrent, reconcileTaskState } = require('./task-state.js');

const SCHEMA_VERSION = 1;
const RUNNER_DIR = ['state', 'runner'];
const SOURCE_EXTRACT_WAIT_MS = 30 * 60000;
const CHILD_CLOSED = new WeakMap();

const iso = () => new Date().toISOString();
const runId = () => `rpr_${crypto.randomUUID()}`;
const runnerDir = (projectDir) => path.join(projectDir, ...RUNNER_DIR);
const activePath = (projectDir) => path.join(runnerDir(projectDir), 'active.json');
const historyPath = (projectDir, id) => path.join(runnerDir(projectDir), 'runs', `${id}.json`);
const defaultEventsPath = (projectDir) => path.join(runnerDir(projectDir), 'events.ndjson');
const defaultVendorEventsPath = (projectDir) => path.join(runnerDir(projectDir), 'vendor-events.ndjson');
const cancelPath = (projectDir) => path.join(runnerDir(projectDir), 'cancel-request.json');

async function readJson(filePath) {
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function ensureInitialArtifacts(projectDir) {
  const artifacts = await loadArtifacts(projectDir);
  if (artifacts.run) return artifacts;
  return initArtifacts(projectDir);
}

function safeRelative(projectDir, item) {
  const relative = path.relative(projectDir, item);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative.replaceAll(path.sep, '/') : null;
}

async function appendLine(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.appendFile(filePath, `${JSON.stringify(value)}\n`, 'utf8');
}

async function findRun(rootDir, id) {
  if (!/^rpr_[0-9a-f-]+$/.test(id)) return null;
  // Projects normally sit one level beneath the migrations root. A bounded recursive
  // lookup also keeps existing runs observable after a project was nested accidentally.
  const pending = [{ directory: rootDir, depth: 0 }];
  while (pending.length) {
    const { directory, depth } = pending.pop();
    const direct = await readJson(historyPath(directory, id));
    if (direct) return direct;
    if (depth >= 3) continue;
    let entries;
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (entry.isDirectory() && !['state', 'orchestration', 'completion', 'execution', 'website'].includes(entry.name)) {
        pending.push({ directory: path.join(directory, entry.name), depth: depth + 1 });
      }
    }
  }
  return null;
}

async function readActive(projectDir) { return readJson(activePath(projectDir)); }

// A `running` active.json from another run blocks a new run only while its supervisor or agent
// child is still alive. A killed runner leaves the record behind; mark it interrupted in its
// history record and remove it so the next run or resume can start.
async function claimActive(projectDir, runId) {
  const active = await readActive(projectDir);
  if (!active || active.runId === runId || active.status !== 'running') return null;
  const alive = [active.pid, active.childPid].some((pid) => Number.isInteger(pid) && pid > 0 && isProcessAlive(pid));
  if (alive) throw new Error(`project already has an active run: ${active.runId}`);
  const stale = { ...active, status: 'interrupted', endedAt: iso(), interruptedReason: 'stale_active_record_dead_pid', recoveredBy: runId };
  if (active.runId) {
    await fs.mkdir(path.dirname(historyPath(projectDir, active.runId)), { recursive: true });
    await writeJsonAtomic(historyPath(projectDir, active.runId), stale);
  }
  try { await fs.unlink(activePath(projectDir)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  process.stderr.write(`replatform: active run ${active.runId} (pid ${active.pid}${active.childPid ? `, child ${active.childPid}` : ''}) is not alive; marked interrupted and continuing.\n`);
  return stale;
}

// A cancel request applies only to the run it names. One left behind for another run is
// archived under runner/canceled-stale/ and ignored, so it cannot cancel the next run.
async function currentCancellation(projectDir, runId) {
  const request = await readJson(cancelPath(projectDir));
  if (!request) return null;
  if (request.runId === runId) return request;
  const archive = path.join(runnerDir(projectDir), 'canceled-stale', `${request.runId || 'unknown'}-${Date.now()}.json`);
  await fs.mkdir(path.dirname(archive), { recursive: true });
  try { await fs.rename(cancelPath(projectDir), archive); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return null;
}

async function applyInvocationInputs(projectDir, inputs) {
  const artifacts = await ensureInitialArtifacts(projectDir);
  const decisions = artifacts.decisions;
  // `--destination existing:<site-id>` is a strategy plus the site to adopt; only the strategy is a decision.
  const existingDestination = typeof inputs.destination === 'string' ? /^existing:(.+)$/.exec(inputs.destination) : null;
  const destinationStrategy = existingDestination ? 'existing' : inputs.destination;
  const mappings = {
    sourceUrl: inputs.sourceUrl,
    sourceMode: inputs.sourceMode,
    fileInputPaths: inputs.fileInputPaths,
    deliveryMode: inputs.deliveryMode,
    targetSiteStrategy: destinationStrategy === undefined ? undefined : normalizeTargetSiteStrategy(destinationStrategy),
    managementImportMode: inputs.managementImportMode,
    notificationMute: inputs.notificationMute,
    wixAccount: inputs.wixAccount ? wixAccountRef(inputs.wixAccount) : undefined,
    ...(inputs.oneClick ? { automationMode: 'one_click' } : {}),
    ...(inputs.dryRun ? { dryRun: true } : {}),
  };
  let changed = false;
  for (const [key, value] of Object.entries(mappings)) {
    if (value === undefined) continue;
    const existing = decisions[key] && decisions[key].value;
    if (existing !== undefined && JSON.stringify(existing) !== JSON.stringify(value)) {
      throw new Error(`CLI input conflicts with existing user decision: ${key}`);
    }
    if (existing === undefined) { updateDecisionObject(decisions, key, value, { source: 'user' }); changed = true; }
  }
  // The site-type pair lands in the same single decisions write. A Harmony
  // flag with no business type records `unknown` (source not_asked) and raises no request.
  if (inputs.siteType !== undefined) {
    const pair = resolveSiteTypePair({
      siteType: inputs.siteType,
      businessType: inputs.siteType === 'harmony' ? (inputs.siteBusinessType || 'unknown') : inputs.siteBusinessType,
      businessTypeSource: inputs.siteType === 'harmony' && !inputs.siteBusinessType ? 'not_asked' : 'user',
    });
    try {
      if (applySiteTypePair(decisions, pair, { rationale: 'replatform CLI --site-type' }).changed) changed = true;
    } catch (error) {
      throw new Error(`CLI input conflicts with existing user decision: targetSiteType (${error.message})`);
    }
  } else if (inputs.siteBusinessType !== undefined) {
    throw new Error('site-business-type is valid only with --site-type harmony');
  }
  if (existingDestination) {
    const wixEnvPath = path.join(projectDir, 'config', 'wix.env');
    let current = {};
    try { current = await readEnvFile(wixEnvPath); } catch (error) { if (!error || error.code !== 'ENOENT') throw error; }
    const recorded = String(current.WIX_SITE_ID || '').trim();
    if (recorded && recorded !== existingDestination[1]) throw new Error('CLI input conflicts with existing user decision: WIX_SITE_ID');
    await upsertEnvFile(wixEnvPath, { WIX_SITE_STRATEGY: 'existing', WIX_SITE_ID: existingDestination[1], ...(inputs.notificationMute ? { WIX_MUTE_NOTIFICATIONS: inputs.notificationMute } : {}) });
  }
  if (changed) await writeJsonAtomic(path.join(projectDir, 'orchestration', 'decisions.json'), decisions);
  return artifacts;
}

async function resumeStaleTelemetry(projectDir) {
  try {
    const { resumeIfStale } = require('../resources/rp-telemetry/lib/telemetry-recorder.js');
    return await resumeIfStale(projectDir, { trigger: 'supervisor' });
  } catch (error) {
    return { resumed: false, reason: 'error', trigger: 'supervisor', error: String((error && error.message) || error) };
  }
}

// A quick import that ended with items to check has no completion receipt: its own record says that it ended. Once the
// user asked for a new design, only the design is left to do; the import must not run again, before or after it.
async function quickEndedWithIssues(projectDir, route, decisions) {
  if (route.nextState !== 'finalizing' || !['yes', 'branch'].includes(decisions?.makeover?.value)) return false;
  if (require('./orchestration-decisions.js').getDecisionValue(decisions, 'managementImportMode') !== 'quick') return false;
  return (await readJson(path.join(projectDir, 'execution', 'quick-run-steps.json')))?.status === 'completed_with_issues';
}

// The records of the makeover's finished phases and of its branch; they change when a design moves on.
function designState(projectDir) {
  const read = (...parts) => { try { return readFileSync(path.join(projectDir, ...parts), 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
  const list = read('orchestration', 'branches.json');
  let branches = [];
  try { branches = JSON.parse(list)?.branches || []; } catch { /* no list yet */ }
  return JSON.stringify([read('makeover', 'run.json'), list, ...branches.filter((entry) => entry.design).map((entry) => read('frontend', 'branches', String(entry.index), 'frontend', 'frontend-copy.json'))]);
}

function bootstrap(projectDir, { hostAgent = null, nextResource = null } = {}) {
  // Only this already-validated absolute path is variable. Intake values stay in artifacts.
  const codexExecution = hostAgent === 'codex'
    ? ' This is the top-level Codex worker for this supervised run: execute the selected resource directly in this worker, do not call collab_tool spawn_agent, wait, or close_agent for stage work, and perform its Developer and QA passes sequentially while preserving the same durable handoffs.'
    : '';
  const stageResource = typeof nextResource === 'string' && nextResource.trim()
    ? nextResource.trim().replace(/^\/+/, '').replace(/\/$/, '')
    : null;
  const stageContract = stageResource
    ? ` The supervisor selected ${stageResource}/. Read the complete active-stage contract at ${stageResource}/SKILL.md from the pinned wix-replatform toolkit before acting; do not infer the stage from the root router alone. ${stageResource === 'resources/rp-mapper'
      ? 'For mapping, also load resources/rp-target-wix/SKILL.md and use resources/rp-target-wix/scripts/domain-knowledge.js to verify target candidates; load the source adapter named by the source platform before deciding mappings.'
      : ''}`
    : '';
  return `Use the installed wix-replatform skill for the migration project at ${projectDir}. Read durable orchestration artifacts and the latest accepted CLI invocation, route, then perform only the selected stage.${stageContract}${codexExecution} Do not claim completion from prose. When human input or review is required, create a durable user action and end this turn; never use an interactive question UI or wait for terminal input.`;
}

// A pending action is intentionally included in the normalized stream. A consumer must be
// able to render and answer a checkpoint from JSONL alone, without first reading a project file.
// Keep this to operator-facing fields; do not expose effects or a later answer here.
function userActionSummary(request) {
  return {
    requestId: request.requestId,
    kind: request.kind,
    stage: request.stage,
    title: request.title,
    prompt: request.prompt,
    response: request.response,
    choices: request.choices,
    artifactRefs: request.artifactRefs,
  };
}

function makeResult({ id, projectDir, outcome, adapter = null, route = null, completion = null, nextAction = null, request = null }) {
  return {
    schemaVersion: SCHEMA_VERSION,
    runId: id,
    project: path.basename(projectDir),
    outcome,
    agent: adapter ? { id: adapter.id, version: adapter.version || null, sessionId: null, selection: adapter.selection || null } : null,
    router: route ? { state: route.nextState, reason: route.reason, nextResource: route.nextResource || null,
      ...(route.reason === 'run_blocked' ? { resumeFrom: route.resumeFrom, resumeWith: route.resumeWith } : {}),
    } : null,
    completion: { validated: Boolean(completion && completion.ok), artifact: completion && completion.ok ? 'completion/migration-completion.json' : null },
    artifacts: request ? request.artifactRefs.map((ref) => ref.path) : route?.reason === 'run_blocked' ? ['orchestration/run.json'] : [],
    ...(request ? {
      requestId: request.requestId,
      kind: request.kind,
      choices: request.choices,
      userAction: userActionSummary(request),
    } : {}),
    ...(route?.blocker ? {blocker:route.blocker} : {}),
    nextAction,
  };
}

function exitCode(result) {
  return ({ completed: 0, completed_with_issues: 16, waiting_for_user: 3, blocked: 4, canceled: 5, interrupted: 5, timed_out: 6 })[result.outcome] ?? 1;
}

class RunController {
  constructor(projectDir, options = {}) {
    this.projectDir = path.resolve(projectDir);
    this.options = { agent: 'auto', maxAgentTurns: 60, maxNoProgressContinuations: 1, gracePeriodMs: 60000, workerStartupTimeoutMs: 120000, ...options };
    this.id = options.runId || runId();
    this.eventFiles = new Set([options.eventsFile || defaultEventsPath(this.projectDir)]);
    this.vendorEventsPath = options.vendorEvents || defaultVendorEventsPath(this.projectDir);
    this.lastObservationAt = Date.now();
    this.child = null;
    this.adapter = null;
    this.taskState = null;
    this.closed = false;
    this.usageLimitWaits = [];
  }

  async emit(type, state, message, extra = {}) {
    const event = { schemaVersion: SCHEMA_VERSION, eventId: `evt_${crypto.randomUUID()}`, timestamp: iso(), runId: this.id, type, state, message, ...extra };
    for (const filePath of this.eventFiles) await appendLine(filePath, event);
    this.options.onEvent?.(event);
    return event;
  }

  async writeRecord(patch = {}) {
    // `startedAt` and `telemetryResume` are carried on the controller and included in every
    // write, because the record is rebuilt from scratch each time. `startedAt` in active.json is
    // what an explicit telemetry `start` inside this run reads to join the session this run
    // opened (one supervisor process is one telemetry session).
    const record = { schemaVersion: SCHEMA_VERSION, runId: this.id, projectDir: this.projectDir, pid: process.pid, childPid: this.child?.pid || null, adapter: this.adapter ? { id: this.adapter.id, version: this.adapter.version || null, selection: this.adapter.selection || null } : null, eventPath: [...this.eventFiles][0], status: 'running', updatedAt: iso(), ...(this.startedAt ? { startedAt: this.startedAt } : {}), ...(this.telemetryResume ? { telemetryResume: this.telemetryResume } : {}), ...(this.usageLimitWaits.length ? { usageLimitWaits: this.usageLimitWaits } : {}), ...patch };
    await fs.mkdir(path.dirname(historyPath(this.projectDir, this.id)), { recursive: true });
    await writeJsonAtomic(historyPath(this.projectDir, this.id), record);
    if (!this.closed) await writeJsonAtomic(activePath(this.projectDir), record);
    return record;
  }

  async updateTasks(change) {
    if (!this.taskState) return null;
    change(this.taskState);
    this.taskState = await writeTaskState(this.projectDir, this.taskState);
    return this.taskState;
  }

  async recordInvocation() {
    const filePath = path.join(this.projectDir, 'orchestration', 'cli-invocations.ndjson');
    const safe = ['agent', 'sourceUrl', 'sourceMode', 'fileInputPaths', 'deliveryMode', 'destination', 'managementImportMode', 'siteType', 'siteBusinessType', 'notificationMute', 'oneClick', 'dryRun'].reduce((out, key) => {
      if (this.options[key] !== undefined) out[key] = this.options[key]; return out;
    }, {});
    await appendLine(filePath, { schemaVersion: SCHEMA_VERSION, runId: this.id, acceptedAt: iso(), options: safe });
  }

  async cancellationRequested() { return currentCancellation(this.projectDir, this.id); }

  async setOrchestrationCancellation(status) {
    const artifacts = await loadArtifacts(this.projectDir);
    if (!artifacts.run) return;
    const run = transitionRun(artifacts.run, { state: status, activePhase: 'orchestration', status, needsUserInput: false, needsLlm: false });
    await writeJsonAtomic(path.join(this.projectDir, 'orchestration', 'run.json'), run);
  }

  async finish(result) {
    if (this.closed) return result;
    this.closed = true;
    if (result.outcome === 'timed_out') {
      // A timed-out run must not leave a detached import writing with no owner. Stop it the way
      // cancel does: it stops before its next write and records its result; the write journal
      // keeps every finished write, so `replatform resume` continues from there.
      const stopped = stopSupervisors(this.projectDir);
      if (stopped.length) result = { ...result, stoppedImportSupervisors: stopped, nextAction: `${result.nextAction ? `${result.nextAction} ` : ''}The running import was stopped (no new writes); replatform resume <project> continues it from its write journal.` };
    }
    if (!result.agent && this.adapter) {
      result = { ...result, agent: { id: this.adapter.id || null, version: this.adapter.version || null, sessionId: null, selection: this.adapter.selection || null } };
    }
    await this.updateTasks((state) => finishCurrent(state, result.outcome === 'waiting_for_user' ? 'waiting_for_input' : result.outcome === 'timed_out' ? 'interrupted' : result.outcome === 'completed_with_issues' ? 'completed' : result.outcome));
    await this.emit('result', result.outcome, 'Run result.', { result });
    await this.writeRecord({ status: result.outcome, result, endedAt: iso() });
    try { await fs.unlink(activePath(this.projectDir)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return result;
  }

  // H15/H50: the installed toolkit and vendored src copies must not change during a run. A
  // baseline at supervisor start; a check after every agent turn restores changes and records an
  // incident for the completion report. Fail-soft: a guard error never stops the run.
  async toolkitIntegrityStep(step, stage = null) {
    if (this.options.toolkitIntegrity === false || toolkitIntegrity.disabled(this.options.env || process.env)) return null;
    const skillRoot = this.options.toolkitSkillRoot || toolkitIntegrity.SKILL_ROOT;
    try {
      if (step === 'baseline') toolkitIntegrity.takeBaseline(this.projectDir, { runId: this.id, skillRoot });
      const incident = toolkitIntegrity.checkAndRestore(this.projectDir, { runId: this.id, stage, skillRoot });
      if (incident) {
        const count = incident.toolkitChanges.length + incident.vendoredChanges.length;
        await this.emit('toolkit_restored', 'running', `Restored ${count} changed toolkit file(s) or vendored copies (${stage || 'run start'}); changed copies kept in quarantine.`, { evidence: { kind: 'toolkit_integrity', ref: toolkitIntegrity.INCIDENTS_PATH }, paths: [...incident.toolkitChanges, ...incident.vendoredChanges].map((change) => change.path).slice(0, 50) });
      }
      return incident;
    } catch (error) {
      toolkitIntegrity.recordGuardError(this.projectDir, { runId: this.id, step, stage, error });
      await this.emit('toolkit_integrity_error', 'running', `Toolkit integrity check failed: ${error.message}`, { evidence: { kind: 'toolkit_integrity', ref: toolkitIntegrity.INCIDENTS_PATH } });
      return null;
    }
  }

  // One close promise per child, armed at launch: an agent that exits while the turn is still
  // recording its start (awaited writes) must not be missed, or the turn waits forever.
  waitForChild() {
    const child = this.child;
    if (!CHILD_CLOSED.has(child)) CHILD_CLOSED.set(child, new Promise((resolve) => child.once('close', (code, signal) => resolve({ code, signal }))));
    return CHILD_CLOSED.get(child);
  }

  // Waits out a usage limit. Returns a cancellation request if one arrives meanwhile.
  async sleepUnlessCanceled(ms) {
    if (typeof this.options.sleep === 'function') { await this.options.sleep(ms); return this.cancellationRequested(); }
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const cancellation = await this.cancellationRequested();
      if (cancellation) return cancellation;
      await new Promise((resolve) => setTimeout(resolve, Math.min(1000, until - Date.now())));
    }
    return this.cancellationRequested();
  }

  // H39: the agent stopped on a usage/token/rate limit. Wait for the reset (or back off) and
  // let the loop run the same route again; bounded, then a clear blocker. Returns
  // { retry: true } or a finished result.
  async handleUsageLimit(limit, route) {
    const now = Date.now();
    const policy = { ...(this.options.usageLimitPolicy || {}) };
    // Never wait past the run's own wall-clock limit; that case is a blocker with the reset time.
    if (this.options.wallTimeoutMs) {
      const remaining = Math.max(0, this.startedAtMs + this.options.wallTimeoutMs - now);
      policy.maxWaitMs = Math.min(policy.maxWaitMs ?? DEFAULT_POLICY.maxWaitMs, remaining);
    }
    const plan = planUsageLimitWait(limit, { attempt: this.usageLimitWaits.length, now, policy });
    const entry = { detectedAt: new Date(now).toISOString(), source: limit.source, message: limit.message, resetsAt: Number.isFinite(limit.resetsAt) ? new Date(limit.resetsAt).toISOString() : null, route: route ? `${route.nextState}:${route.reason}` : null, decision: plan.wait ? 'wait' : plan.reason, waitMs: plan.waitMs ?? null, basis: plan.basis || null, attempt: plan.attempt, maxWaits: plan.maxWaits };
    this.usageLimitWaits.push(entry);
    if (!plan.wait) {
      await this.writeRecord();
      await this.emit('agent_usage_limit', 'running', `Agent stopped on a usage limit; not waiting again (${plan.reason}).`, { usageLimit: entry, evidence: { kind: 'vendor_event', ref: this.adapter.id } });
      const nextAction = plan.reason === 'reset_too_far'
        ? `The agent's usage limit resets at ${plan.resetsAt}, later than the automatic wait allows. Run replatform resume ${this.projectDir} after that time.`
        : `The agent hit its usage limit ${plan.maxWaits + 1} times in this run; automatic waits are used up. Check the agent account's limits, then run replatform resume ${this.projectDir}.`;
      return this.finish({ ...makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'blocked', route, nextAction }), usageLimit: { reason: plan.reason, waits: this.usageLimitWaits } });
    }
    const resumeAt = new Date(now + plan.waitMs).toISOString();
    await this.writeRecord({ waitingUntil: resumeAt });
    await this.emit('agent_usage_limit', 'running', `Agent stopped on a usage limit; waiting until ${resumeAt} (${plan.basis === 'reset_time' ? 'stated reset time' : 'backoff'}, attempt ${plan.attempt} of ${plan.maxWaits}), then resuming.`, { usageLimit: entry, resumeAt, evidence: { kind: 'vendor_event', ref: this.adapter.id } });
    const cancellation = await this.sleepUnlessCanceled(plan.waitMs);
    if (cancellation) return this.cancel(cancellation);
    await this.writeRecord();
    await this.emit('agent_resuming', 'running', 'Usage-limit wait finished; resuming the run.', { attempt: plan.attempt, evidence: { kind: 'usage_limit', ref: this.adapter.id } });
    return { retry: true };
  }

  async run() {
    await fs.mkdir(this.projectDir, { recursive: true });
    await claimActive(this.projectDir, this.id);
    await applyInvocationInputs(this.projectDir, this.options);
    const existing = await loadArtifacts(this.projectDir);
    const resumeHold = this.options.resume && this.options.resumeBlocked !== false;
    if (this.options.resume && (existing.run?.status !== 'blocked' || resumeHold) && ['canceled', 'interrupted', 'cancel_requested', 'blocked'].includes(existing.run?.status)) {
      const resumed = transitionRun(existing.run, { state: 'initialized', activePhase: 'orchestration', status: 'running', needsUserInput: false, needsLlm: false });
      await writeJsonAtomic(path.join(this.projectDir, 'orchestration', 'run.json'), resumed);
      try { await fs.unlink(cancelPath(this.projectDir)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    // Once per supervisor process, before the first loop iteration: a supervisor start is a new
    // execution, so an open telemetry journal records a new session (or joins one opened in the
    // last minute). Never from the loop, the router or `status`. Fail-soft and silent: the
    // result lives only in this run's record, never in the event stream or on screen.
    this.startedAt = iso();
    this.telemetryResume = existing.run?.status === 'blocked' && !resumeHold
      ? { resumed: false, reason: 'run_blocked', trigger: 'supervisor' }
      : await resumeStaleTelemetry(this.projectDir);
    await this.recordInvocation();
    await this.writeRecord();
    const persistedTaskState = await readTaskState(this.projectDir);
    this.taskState = persistedTaskState?.runId === this.id ? await reconcileTaskState(this.projectDir, persistedTaskState) : createTaskState(this.id);
    await writeTaskState(this.projectDir, this.taskState);
    await this.emit('started', 'running', 'Supervisor started.', { evidence: { kind: 'process', ref: String(process.pid) } });
    await this.toolkitIntegrityStep('baseline', 'run_start');
    const started = Date.now();
    this.startedAtMs = started;
    let turns = 0;
    let sameRoute = 0;
    let priorRoute = null;
    let designStopped = false;
    const workerStartupRetries = new Map();
    while (turns <= this.options.maxAgentTurns) {
      const cancellation = await this.cancellationRequested();
      if (cancellation) return this.cancel(cancellation);
      if (this.options.wallTimeoutMs && Date.now() - started > this.options.wallTimeoutMs) {
        return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'timed_out', nextAction: 'Resume with replatform resume <project> after investigating the timeout.' }));
      }
      const artifacts = await loadArtifacts(this.projectDir);
      // An explicit operator hold precedes pending requests and stale-request recovery.
      const actionGate = artifacts.run?.status === 'blocked' ? null : await pendingUserActionGate(this.projectDir);
      if (actionGate?.request) {
        const request = actionGate.request;
        await this.updateTasks((state) => waitForInput(state, request));
        const route = { nextState: 'awaiting_user_action', reason: 'pending_user_action', nextResource: null };
        await this.emit('user_action_requested', 'waiting_for_user', request.prompt, {
          requestId: request.requestId,
          title: request.title,
          userAction: userActionSummary(request),
          evidence: { kind: 'user_action', ref: `orchestration/user-actions/${request.requestId}.json` },
        });
        await this.emit('waiting_for_user', 'waiting_for_user', 'Waiting for a durable user action answer.', { requestId: request.requestId });
        const response = request.response.mode === 'choice'
          ? `--choice <${request.choices.map((choice) => choice.id).join('|')}>`
          : request.response.mode === 'text' ? '--text "<answer>"' : '--acknowledge';
        return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'waiting_for_user', route, request, nextAction: `replatform answer --project ${this.projectDir} --request-id ${request.requestId} ${response} --continue` }));
      }
      let route = await determineNextStep(this.projectDir, artifacts);
      let importEnd = null;
      await this.updateTasks((state) => selectRoute(state, route));
      await this.emit('routed', 'running', route.reason, { evidence: { kind: 'router', ref: route.nextResource || route.reason }, route });
      if (!route.ok) return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'failed', route, nextAction: 'Inspect orchestration artifacts and repair the reported validation error.' }));
      // The existing-site mute question is a durable request, not an agent turn: the next
      // pass finds it pending and waits for `replatform answer`.
      if (route.reason === 'missing_notification_mute_decision') {
        await require('./notification-mute.js').ensureNotificationMuteRequest(this.projectDir);
        continue;
      }
      if (route.nextState === 'completed') {
        const completionInputs = await loadMigrationCompletionInputs(this.projectDir);
        const completion = validateMigrationCompletion(completionInputs.completion, { ...completionInputs, deliveryMode: require('./orchestration-decisions.js').getCompletionDeliveryMode(artifacts.decisions || {}) });
        if (completion.ok) importEnd = { outcome: 'completed', completion };
      } else if (await quickEndedWithIssues(this.projectDir, route, artifacts.decisions)) {
        importEnd = { outcome: 'completed_with_issues' };
      }
      // The user also asked for a new design: it is the next stage. When it cannot run or does not move on, the import still ends as it did.
      if (route.makeover && !designStopped && turns < this.options.maxAgentTurns) {
        this.adapter ||= chooseAdapter(this.options.agent, { agentPath: this.options.agentPath });
        if (this.adapter.ok) route = { ...route, nextResource: route.makeover.resource };
        else this.adapter = null;
      }
      if (importEnd && route.nextResource !== route.makeover?.resource) {
        const nextAction = [
          importEnd.outcome === 'completed_with_issues' && 'The import is finished; the items to check are in execution/review/migration-handoff.md.',
          route.makeover && `${importEnd.completion ? 'The import is finished. ' : ''}${route.makeover.next === 'branch' ? 'The branch with the new design is not ready yet' : 'The new design the user asked for is not made yet'}: use replatform resume <project> to continue it.`,
        ].filter(Boolean).join(' ') || null;
        return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, route, ...importEnd, nextAction }));
      }
      if (['blocked', 'canceled', 'interrupted', 'cancel_requested'].includes(route.nextState)) {
        const outcome = route.nextState === 'cancel_requested' ? 'interrupted' : route.nextState;
        return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome, route, nextAction: route.reason === 'run_blocked' ? route.blocker.requiredInput : route.nextState === 'blocked' ? 'Inspect the route reason and satisfy the named prerequisite.' : 'Use replatform resume <project> when ready.' }));
      }
      const routeKey = `${route.nextState}:${route.reason}:${route.nextResource || ''}`;
      sameRoute = routeKey === priorRoute ? sameRoute + 1 : 0;
      priorRoute = routeKey;
      if (sameRoute > this.options.maxNoProgressContinuations) {
        if (route.makeover && !designStopped) { designStopped = true; sameRoute = 0; priorRoute = null; continue; }
        // A route with a settler does not end the run: its leftover becomes a toolkit gap or cutover
        // task, the gates honor it, and the run routes again. Each settlement must cover something
        // new, so this ends (lib/route-settlement.js).
        let settlement = { settled: false };
        try { settlement = require('./route-settlement.js').settleRoute(this.projectDir, route); } catch { /* stop as before */ }
        if (settlement.settled) {
          await this.emit('route_settled', 'running', `Pass limit reached for ${route.reason}; the leftover is recorded and the run continues.`, { route, settled: settlement.rows.map((row) => row.unit || row.errors?.[0]), evidence: { kind: 'route_settlement', ref: 'execution/route-settlements.json' } });
          sameRoute = 0;
          priorRoute = null;
          continue;
        }
        return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'blocked', route, nextAction: 'The selected stage made no durable progress; inspect its artifacts before resuming.' }));
      }
      if (turns >= this.options.maxAgentTurns) return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'timed_out', route, nextAction: 'Maximum agent turns reached; resume after inspecting artifacts.' }));
      if (!this.adapter) {
        this.adapter = chooseAdapter(this.options.agent, { agentPath: this.options.agentPath });
        if (!this.adapter.ok) return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'failed', route, nextAction: 'Run replatform doctor and authenticate an installed supported agent.' }));
      }
      // The toolkit's own work for the stage (plan pre-fill, extractor install, codegen scaffold)
      // runs before the agent starts, so the agent never has to remember it.
      // Mapping pre-fills from the read-only source extract that discovery started in the
      // background: wait for it here (the event loop stays free), up to SOURCE_EXTRACT_WAIT_MS.
      if (route.nextState === 'mapping_running') {
        try {
          const bg = require('./source-extract-background.js');
          bg.startSourceExtract(this.projectDir, { platform: require('./stage-entry.js').platformOf(this.projectDir, null), retry: true });
          if (['starting', 'running'].includes(bg.waitForSourceExtract(this.projectDir)?.status)) {
            await this.emit('progress', 'running', 'Waiting for the toolkit source extract before mapping.', { evidence: { kind: 'stage_entry', ref: bg.STATUS } });
            await bg.waitForSourceExtractAsync(this.projectDir, { timeoutMs: SOURCE_EXTRACT_WAIT_MS });
          }
        } catch { /* the stage entry below waits briefly and reports a running extract */ }
      }
      try {
        const stagePrepared = require('./stage-entry.js').prepareStage(this.projectDir, route);
        if (stagePrepared) await this.emit('progress', 'running', 'Toolkit prepared the stage.', { stagePrepared, evidence: { kind: 'stage_entry', ref: stagePrepared.stage } });
      } catch { /* the route script runs it again, and the stage's own checks still run */ }
      turns += 1;
      let directAgentId = null;
      const pendingWorkers = new Map();
      const activeWorkers = new Map();
      let workerReports = Promise.resolve();
      const queueWorkerReport = (report) => {
        workerReports = workerReports.then(async () => {
          let accepted = false;
          await this.updateTasks((state) => { const task = state.tasks.find((item) => item.state === 'running'); accepted = Boolean(task) && recordWorker(state, task.taskId, this.adapter.id, report); });
          if (!accepted) await this.emit('protocol_error', 'running', 'Ignored malformed agent worker report.', { evidence: { kind: 'adapter_protocol', ref: this.adapter.id } });
        });
      };
      // Mark the route running before launch: a fast adapter can report a child during
      // launch itself, and that report must not race the durable task creation below.
      await this.updateTasks((state) => startRoute(state, route));
      // Long tools the agent starts (in the background too) write here; growth counts as activity.
      const progressLog = projectProgressLog(this.projectDir);
      // Activity is any toolkit journal growing (progress log, import write journal, ...) or any
      // toolkit job alive (lib/background-work.js). The turn is idle only when neither holds.
      let lastProgressMark = activityMark(this.projectDir);
      const turnStartProgressMark = lastProgressMark;
      const designAtStart = designState(this.projectDir);
      let liveCheckedAt = 0;
      let turnUsageLimit = null;
      let progressCheckedAt = Date.now();
      // The idle clock starts with this turn: setup, a usage-limit wait or the quiet end of the
      // previous turn is not this agent being idle.
      this.lastObservationAt = Date.now();
      this.child = launch(this.adapter.id, { cwd: this.projectDir, executablePath: this.options.agentPath, env: { PROGRESS_LOG: progressLog, REPLATFORM_SUPERVISED_RUN: this.id }, prompt: bootstrap(this.projectDir, { hostAgent: this.adapter.id, nextResource: route.nextResource }), onWorker: (worker) => {
        const reports = Array.isArray(worker) ? worker : [worker];
        for (const report of reports) {
          if (report.state === 'starting') pendingWorkers.set(report.workerId, { ...report, firstSeenAt: pendingWorkers.get(report.workerId)?.firstSeenAt || Date.now() });
          else {
            const firstSeenAt = pendingWorkers.get(report.workerId)?.firstSeenAt || activeWorkers.get(report.workerId)?.firstSeenAt || Date.now();
            pendingWorkers.delete(report.workerId);
            // A worker the stream reports as running (even as its first report) is polled for activity until it
            // ends, so its output keeps counting toward the idle timeout. `firstSeenAt` bounds the handoff search.
            if (report.state === 'running') activeWorkers.set(report.workerId, { ...report, firstSeenAt });
            else activeWorkers.delete(report.workerId);
          }
          queueWorkerReport(report);
        }
      }, onEvent: async (event) => {
        this.lastObservationAt = Date.now();
        turnUsageLimit = mergeUsageLimit(turnUsageLimit, detectUsageLimitEvent(event));
        if (this.vendorEventsPath && event.type === 'vendor_event') await appendLine(this.vendorEventsPath, event.raw);
        await this.emit(event.type === 'vendor_event' ? 'progress' : 'progress', 'running', 'Observed agent output.', { evidence: { kind: event.type, ref: this.adapter.id } });
      } });
      this.waitForChild();
      await this.updateTasks((state) => {
        const task = startRoute(state, route);
        directAgentId = startDirectAgent(state, task, this.adapter.id, this.child.pid).agentId;
      });
      await this.writeRecord({ childPid: this.child.pid, childProcessGroup: this.child.pid });
      await this.emit('agent_started', 'running', `Started ${this.adapter.id} agent turn (${this.adapter.selection?.reason || 'selection reason unavailable'}).`, { agent: { id: this.adapter.id, selection: this.adapter.selection || null }, evidence: { kind: 'process', ref: String(this.child.pid) } });
      const childDone = this.waitForChild();
      const heartbeat = this.options.statusIntervalMs ? setInterval(async () => {
        const elapsed = Date.now() - this.lastObservationAt;
        if (elapsed >= this.options.statusIntervalMs) await this.emit('heartbeat', 'running', 'Agent process is alive; no newer progress was observed.', { lastObservedAt: new Date(this.lastObservationAt).toISOString(), elapsedSinceObservationMs: elapsed, evidence: { kind: 'process', ref: String(this.child?.pid) } });
      }, Math.max(1000, this.options.statusIntervalMs)) : null;
      let finished = null;
      let workerStartupTimeout = null;
      // A second terminal communicates through the durable request file. Polling that
      // file is intentionally mundane: it works for foreground and detached ownership
      // without introducing a daemon socket or an interactive stdin channel.
      while (!finished) {
        finished = await Promise.race([
          childDone,
          new Promise((resolve) => setTimeout(() => resolve(null), 100)),
        ]);
        if (!finished && await this.cancellationRequested()) {
          if (heartbeat) clearInterval(heartbeat);
          return this.cancel(await this.cancellationRequested());
        }
        if (!finished && Date.now() - progressCheckedAt >= 1000) {
          progressCheckedAt = Date.now();
          const mark = activityMark(this.projectDir);
          if (mark !== lastProgressMark) { lastProgressMark = mark; this.lastObservationAt = Date.now(); }
          else if (Date.now() - liveCheckedAt >= (this.options.liveJobPollMs ?? LIVE_JOB_POLL_MS)) {
            liveCheckedAt = Date.now();
            if (liveToolkitJobs(this.projectDir).length) this.lastObservationAt = Date.now();
          }
        }
        const wallExpired = this.options.wallTimeoutMs && Date.now() - this.startedAtMs > this.options.wallTimeoutMs;
        const idleExpired = this.options.idleTimeoutMs && Date.now() - this.lastObservationAt > this.options.idleTimeoutMs;
        if (!finished && (pendingWorkers.size > 0 || activeWorkers.size > 0)) {
          const reconciled = await reconcileWorkers(this.adapter.id, [...pendingWorkers.values(), ...activeWorkers.values()], { cwd: this.projectDir, env: this.options.env || process.env });
          for (const report of reconciled) {
            // A worker that is writing session output or a handoff is observable progress. A running worker
            // keeps being polled until it ends: without this a parent waiting on a long worker is cancelled
            // at the idle timeout while the worker is busy.
            if (Number.isFinite(report.lastActivityAt)) this.lastObservationAt = Math.max(this.lastObservationAt, report.lastActivityAt);
            if (report.state === 'starting') continue;
            const wasActive = activeWorkers.has(report.workerId);
            pendingWorkers.delete(report.workerId);
            if (report.state === 'running') {
              activeWorkers.set(report.workerId, report);
              if (wasActive) continue; // already recorded as running; only its activity time mattered
            } else {
              activeWorkers.delete(report.workerId);
            }
            queueWorkerReport(report);
          }
        }
        const stalledWorker = [...pendingWorkers.values()].find((worker) => Date.now() - worker.firstSeenAt >= this.options.workerStartupTimeoutMs);
        if (!finished && stalledWorker) {
          workerStartupTimeout = stalledWorker;
          await this.emit('worker_start_timeout', 'running', `Codex worker ${stalledWorker.workerId} did not leave startup state within ${this.options.workerStartupTimeoutMs}ms.`, {
            workerId: stalledWorker.workerId,
            workerState: stalledWorker.state,
            evidence: { kind: 'vendor_event', ref: this.adapter.id },
          });
          requestCancel(this.child);
          const stopped = await Promise.race([childDone, new Promise((resolve) => setTimeout(() => resolve(null), this.options.gracePeriodMs))]);
          if (!stopped) {
            try { process.kill(-this.child.pid, 'SIGKILL'); } catch { this.child.kill('SIGKILL'); }
          }
          break;
        }
        if (!finished && (wallExpired || idleExpired)) {
          if (heartbeat) clearInterval(heartbeat);
          requestCancel(this.child);
          const stopped = await Promise.race([childDone, new Promise((resolve) => setTimeout(() => resolve(null), this.options.gracePeriodMs))]);
          if (!stopped) {
            try { process.kill(-this.child.pid, 'SIGKILL'); } catch { this.child.kill('SIGKILL'); }
          }
          return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'timed_out', route, nextAction: wallExpired ? 'The configured wall-clock timeout elapsed; inspect diagnostics and resume.' : 'Agent made no observable progress (no output, no toolkit journal growth, no live toolkit job) before the idle timeout; inspect diagnostics and resume.' }));
        }
      }
      if (heartbeat) clearInterval(heartbeat);
      this.child = null;
      await workerReports;
      await this.toolkitIntegrityStep('check', `${route.nextState}:${route.reason}`);
      const childOutcome = workerStartupTimeout ? 'failed' : finished.code === 0 ? 'completed' : 'failed';
      await this.updateTasks((state) => {
        finishDirectAgent(state, directAgentId, childOutcome);
        if (childOutcome !== 'completed') finishWorkers(state, state.tasks.find((item) => item.state === 'running')?.taskId, 'failed');
      });
      if (turnUsageLimit?.terminal && !workerStartupTimeout) {
        const handled = await this.handleUsageLimit(turnUsageLimit, route);
        if (!handled.retry) return handled;
        // A limit stop is not a used turn and not a no-progress repeat of the route.
        turns -= 1;
        sameRoute = -1;
        continue;
      }
      if (workerStartupTimeout) {
        const retries = workerStartupRetries.get(routeKey) || 0;
        if (retries < 1) {
          workerStartupRetries.set(routeKey, retries + 1);
          // The retry is a bounded recovery path even when the caller disabled ordinary
          // same-route continuations. The next pass must reach launch once.
          sameRoute = -1;
          await this.emit('agent_retrying', 'running', 'Retrying the route once after a sub-worker failed to start.', { workerId: workerStartupTimeout.workerId, retry: retries + 1, evidence: { kind: 'adapter_protocol', ref: this.adapter.id } });
          continue;
        }
        return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'failed', route, nextAction: `A sub-worker remained in startup state after one retry (${workerStartupTimeout.workerId}); inspect vendor diagnostics and relaunch the run.` }));
      }
      if (finished.code !== 0) return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'failed', route, nextAction: `Agent exited with ${finished.code ?? finished.signal}; inspect vendor diagnostics and resume.` }));
      // A long step (an import) can outlive the agent turn that started it. A turn during which the
      // project's progress log grew made durable progress, so the same route next is a
      // continuation, not a no-progress repeat.
      if (activityMark(this.projectDir) !== turnStartProgressMark || designState(this.projectDir) !== designAtStart) sameRoute = -1;
    }
    return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'timed_out' }));
  }

  async cancel(request) {
    await this.setOrchestrationCancellation('cancel_requested');
    await this.emit('cancel_requested', 'cancel_requested', request.reason || 'Cancellation requested.');
    // An import runs detached from the agent (it outlives the host's tool-call limit), so killing
    // the agent does not reach it. Stop it explicitly: no new writes; the next resume continues it.
    stopSupervisors(this.projectDir);
    if (!this.child) {
      await this.setOrchestrationCancellation('canceled');
      await this.emit('canceled', 'canceled', 'Cancellation confirmed; no active child remained.');
      return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'canceled', nextAction: 'Use replatform resume <project> when ready.' }));
    }
    requestCancel(this.child);
    const grace = request.gracePeriodMs || this.options.gracePeriodMs;
    const done = await Promise.race([this.waitForChild(), new Promise((resolve) => setTimeout(() => resolve(null), grace))]);
    if (done) {
      await this.setOrchestrationCancellation('canceled');
      await this.emit('canceled', 'canceled', 'Agent exited during cancellation grace period.');
      return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'canceled' }));
    }
    try { process.kill(-this.child.pid, 'SIGKILL'); } catch { this.child.kill('SIGKILL'); }
    await this.setOrchestrationCancellation('interrupted');
    await this.emit('interrupted', 'interrupted', 'Agent required forced termination.');
    return this.finish(makeResult({ id: this.id, projectDir: this.projectDir, outcome: 'interrupted' }));
  }
}

async function requestCancellation(projectDir, { reason = 'canceled by operator', gracePeriodMs = 60000 } = {}) {
  const active = await readActive(projectDir);
  if (!active || active.status !== 'running') throw new Error('no controllable active run exists');
  const request = { schemaVersion: SCHEMA_VERSION, runId: active.runId, requestedAt: iso(), reason, gracePeriodMs };
  await writeJsonAtomic(cancelPath(projectDir), request);
  return { active, request };
}

module.exports = { SCHEMA_VERSION, RunController, runnerDir, activePath, historyPath, defaultEventsPath, defaultVendorEventsPath, readActive, claimActive, currentCancellation, findRun, requestCancellation, applyInvocationInputs, makeResult, exitCode, safeRelative, readJson, userActionSummary, bootstrap };
