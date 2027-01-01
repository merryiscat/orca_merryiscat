import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { NotNowError } from '../errors.ts'
import {
  isPassed,
  ofKind,
  ofTask,
  readDecisions,
  type DecisionRecord
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { readReviews, reviewsOf } from '../records/reviews.ts'
import { git, gitSucceeds, headCommit } from './git.ts'
import { isRecord, orca, OrcaError, textField, type OrcaResult } from './orca-command.ts'
import { HERE_NAME } from './start-task.ts'

const run = promisify(execFile)

type Records = readonly DecisionRecord[]
/** What the records say of a workspace this orchestra made. `asked` is just before it was made. */
type Made = { task: string; orcaTask: string; workspace: string; asked: number }
/** The same workspace as Orca knows it now. */
type Found = Made & { path: string; selector: string; createdAt: number }
/** A worker Orca calls over, and what `worker-show` says of the panes that would close with it. */
type Settled = {
  id: string
  task: string
  workspace: string
  /** Where its agent is listed. */
  pane: string
  /** Its own terminal and the setup's. A startup tab is not one: the person may be using it. */
  beside: string[]
  /** A follow-up has its terminal now, so nothing is left that is its own to close. */
  handedOn: boolean
  /** It never had a terminal, or its chat ended. */
  gone: boolean
  /** Orca did not find its terminal: ended, or only not read this time. */
  lost: boolean
  /** Its live terminal shows a question, or Orca could not tell. A chat's question is in its state. */
  mayAsk: boolean
}
export type Tidied = {
  /** Tasks whose agents this closed, with none left open. */
  stopped: string[]
  removed: { workspace: string; branch: string }[]
  /** Orca took these on but had not finished when it answered. */
  removing: string[]
  kept: { workspace: string; why: string }[]
  /** Tasks with an agent that is still open, even if this closed another of theirs. */
  failed: { task: string; why: string }[]
  /** What cut it short. Everything above still happened. */
  error?: string
}

const SETTLED = ['succeeded', 'failed', 'stopped', 'abandoned']
/** Orca's codes for an agent the person chose to keep or took over. */
const HELD = /user_kept|user_takeover/
/** Terminals Orca opened for a worker that may close with it, by the role it gives them. */
const CLOSES_ALONG = ['agent', 'setup']
/** What git keeps in a workspace's own directory while it has edits set aside or work half done. */
const HALF_DONE = [
  'MERGE_AUTOSTASH',
  'MERGE_HEAD',
  'CHERRY_PICK_HEAD',
  'REVERT_HEAD',
  'BISECT_LOG',
  'rebase-merge',
  'rebase-apply',
  'sequencer'
]

function folderOf(workspace: string): string {
  // Orca names a workspace "<repo id>::<path>".
  return resolve(workspace.split('::').at(-1) ?? workspace)
}

function orcaErrorOf(error: unknown): Record<string, unknown> {
  try {
    const reply: unknown = JSON.parse(error instanceof Error ? error.message : '')
    return isRecord(reply) && isRecord(reply.error) ? reply.error : {}
  } catch {
    // Not every failure comes as Orca's JSON.
    return {}
  }
}

function reasonOf(error: unknown): string {
  const { code, message } = orcaErrorOf(error)
  if (typeof message === 'string') {
    return `${String(code)}: ${message}`
  }
  return (error instanceof Error ? error.message : 'unknown').slice(0, 500)
}

/** Another attempt at the same work was picked, and this one was not taken up again since. */
function isPassedOver({ plan }: Orchestra, records: Records, task: string): boolean {
  const rival = plan.tasks.find(({ id }) => id === task)?.rival
  const attempts = plan.tasks.filter((one) => rival && one.rival === rival).map(({ id }) => id)
  const at = records.findLastIndex((one) => one.kind === 'picked' && attempts.includes(one.task))
  const picked = records[at]
  const since = ofTask(records.slice(at + 1), task)
  return (
    picked?.kind === 'picked' &&
    picked.task !== task &&
    !since.some(({ kind }) => kind === 'assign' || kind === 'follow_up')
  )
}

/** Dropped, which also takes it out of the plan, or passed over: its work is not wanted. */
function isGivenUp(orchestra: Orchestra, records: Records, task: string): boolean {
  const last = ofTask(records, task).at(-1)
  return last?.kind === 'dropped' || isPassedOver(orchestra, records, task)
}

function isUnfinished(orchestra: Orchestra, records: Records, task: string): boolean {
  return !isPassed(records, task) && !isGivenUp(orchestra, records, task)
}

/** Tasks begun or sent back since the last report and not over yet: their workers still work. */
function openTasks(orchestra: Orchestra, records: Records): Set<string> {
  const since = records.slice(records.findLastIndex(({ kind }) => kind === 'done') + 1)
  const begun = since.flatMap((record) =>
    record.kind === 'assign' || record.kind === 'follow_up' ? record.task : []
  )
  return new Set(begun.filter((task) => isUnfinished(orchestra, records, task)))
}

/** Returns null only when Orca says it knows no such workspace; any other failure is thrown. */
async function showWorkspace(selector: string): Promise<OrcaResult | null> {
  try {
    const { worktree } = await orca(['worktree', 'show', '--worktree', selector])
    return isRecord(worktree) ? worktree : {}
  } catch (error) {
    if (orcaErrorOf(error).code === 'selector_not_found') {
      return null
    }
    throw error
  }
}

/** Workspaces unfinished tasks run in or are planned for, whoever they were made for, and why. */
async function workspacesInUse(
  orchestra: Orchestra,
  records: Records
): Promise<Map<string, string>> {
  const inUse = new Map<string, string>()
  const add = (workspace: string, task: string): unknown =>
    isUnfinished(orchestra, records, task) &&
    inUse.set(folderOf(workspace), `${task} uses it and is not finished`)
  for (const { task, used } of ofKind(records, 'started')) {
    if (used.workspace) {
      add(used.workspace, task)
    }
  }
  for (const { id, workspace } of orchestra.plan.tasks) {
    if (workspace && workspace !== HERE_NAME && isUnfinished(orchestra, records, id)) {
      // A plan may name it in any way Orca understands.
      const worktree = await showWorkspace(workspace)
      if (worktree) {
        add(textField(worktree, 'id'), id)
      }
    }
  }
  return inUse
}

async function workersOf(orcaRun: string): Promise<OrcaResult[]> {
  const found: OrcaResult[] = []
  let page: string[] = []
  do {
    const reply = await orca([
      'orchestration',
      'worker-list',
      '--run',
      orcaRun,
      '--limit',
      '100',
      ...page
    ])
    found.push(...(Array.isArray(reply.workers) ? reply.workers : []).filter(isRecord))
    page = typeof reply.nextCursor === 'string' ? ['--cursor', reply.nextCursor] : []
  } while (page.length > 0)
  return found
}

function paneOf(place: unknown): string {
  return isRecord(place) ? `${String(place.tabId)}:${String(place.leafId)}` : ''
}

/** A chat worker's own key shares only the session with the key its chat is listed under. */
function addressOf(pane: unknown): string {
  const key = String(pane)
  return key.startsWith('structured-agent-session-') ? key.slice(0, key.lastIndexOf(':')) : key
}

async function showSettled(id: string, task: string, workspace: string): Promise<Settled> {
  const { dispatch, worker, terminal, observation, handedOnTo } = await orca([
    'orchestration',
    'worker-show',
    '--dispatch',
    id,
    '--full'
  ])
  const effects = isRecord(worker) && Array.isArray(worker.effects) ? worker.effects : []
  const { status, agentWait } = isRecord(observation) ? observation : {}
  return {
    id,
    task,
    workspace,
    pane: addressOf(isRecord(dispatch) ? dispatch.assigneePaneKey : undefined),
    beside: effects
      .filter((one) => isRecord(one) && CLOSES_ALONG.includes(String(one.role)) && 'leafId' in one)
      .map(paneOf),
    // Until the follow-up is closed, Orca shows this one the same live terminal as its own.
    handedOn: typeof handedOnTo === 'string',
    // A terminal that ended but is still there can be an agent put to sleep in the middle of its work.
    gone: terminal === null && (status === 'unattached' || status === 'exited'),
    // A release looks again, and closes what it then finds whatever that is doing.
    lost: status === 'missing',
    // Null is Orca's word for having looked and found none; an agent can ask after its turn is done.
    mayAsk: terminal !== null && status !== 'exited' && agentWait !== null
  }
}

/** Orca closes a settled worker on request even while someone has its agent at work again. */
async function reasonNotToClose(
  { pane, gone, lost, mayAsk, workspace }: Settled,
  isMade: boolean,
  ours: ReadonlySet<string>
): Promise<string | null> {
  if (lost) {
    return 'its terminal could not be found'
  }
  const { agents } = await orca(['agent', 'list'])
  const listed = (Array.isArray(agents) ? agents : []).filter(isRecord)
  const states = listed.filter((one) => addressOf(one.paneKey) === pane).map(({ state }) => state)
  if (states.some((state) => state !== 'done')) {
    return 'its agent is at work or waits for an answer'
  }
  if (states.length === 0 && !gone) {
    return 'its agent cannot be shown to be at rest'
  }
  if (mayAsk) {
    return 'its agent may be asking something on its screen'
  }
  // Terminals the agent opened close with it, and Orca does not say which they are. Where others
  // work too, as beside the conductor, they cannot be told apart.
  const selector = `id:${workspace}`
  return isMade && (await showWorkspace(selector)) ? somethingOpen(selector, ours) : null
}

/** `why` is set when the agent is still there. Neither is, when there was nothing left to close. */
async function closeAgent(id: string): Promise<{ closed: boolean; why: string | null }> {
  const { state, reason, processAction } = await orca([
    'orchestration',
    'worker-release',
    '--dispatch',
    id
  ])
  const over =
    state === 'released' ||
    state === 'already_released' ||
    reason === 'no_owned_resource' ||
    reason === 'ownership_transferred'
  // Orca also calls a worker released that never had a terminal.
  return { closed: over && processAction !== 'none', why: over ? null : String(reason ?? state) }
}

/** Each workspace made for this orchestra, by its folder. */
function madeWorkspaces(orchestra: Orchestra, records: Records): Map<string, Made> {
  const made = new Map<string, Made>()
  for (const { id, at, task, orcaTask, where } of ofKind(records, 'assign')) {
    const used = ofKind(records, 'started').find(({ of }) => of === id)?.used
    if ((where !== 'new-child' && where !== 'new-top-level') || !used?.workspace) {
      continue
    }
    const path = folderOf(used.workspace)
    // The first start made it; a retry only came back to it.
    if (path !== resolve(orchestra.workspace) && !made.has(path)) {
      made.set(path, { task, orcaTask, workspace: used.workspace, asked: Date.parse(at) })
    }
  }
  return made
}

function isSameWorkspace(now: Record<string, unknown>, made: Made): boolean {
  // Orca keeps which of its tasks a workspace was made for, and never hands that on with the path.
  const origin = now.orchestrationProvenance
  return isRecord(origin) && origin.taskId === made.orcaTask
}

/** Orca does not notice when git alone puts another checkout at the path; git's log of HEAD tells. */
async function isSameCheckout({ asked, createdAt }: Found, gitDir: string): Promise<boolean> {
  // Read directly: without this log, git reflog quietly answers with the branch's, which outlives it.
  const log = await readFile(join(gitDir, 'logs', 'HEAD'), 'utf8').catch(() => '')
  const seconds = Number(/^[^\n]*> (\d+) [+-]\d{4}/.exec(log)?.[1])
  // Remade there it is younger than the workspace, and moved there it is older than our request.
  return seconds >= Math.floor(asked / 1000) && seconds * 1000 <= createdAt
}

async function pullRequestOf(path: string, url: string): Promise<Record<string, unknown>> {
  const { stdout } = await run('gh', ['pr', 'view', url, '--json', 'state,headRefOid'], {
    cwd: path,
    windowsHide: true
  })
  const reply: unknown = JSON.parse(stdout)
  return isRecord(reply) ? reply : {}
}

/** Why this folder is not, or may not stay, exactly the approved commit; null is any on a branch. */
async function changedSince(found: Found, commit: string | null): Promise<string | null> {
  const { path, selector } = found
  const gitDir = await git(path, 'rev-parse', '--absolute-git-dir')
  if (!(await isSameCheckout(found, gitDir))) {
    return 'it cannot be shown to be the checkout Orca made'
  }
  if ((await git(path, 'branch', '--show-current')) === '') {
    return 'it is not on a branch'
  }
  if (commit !== null && (await headCommit(path)) !== commit) {
    return 'its last commit is not the one that passed review'
  }
  // Named outright: a person's git settings can leave new files out of the status.
  if ((await git(path, 'status', '--porcelain', '--untracked-files=normal')) !== '') {
    return 'it has uncommitted changes'
  }
  // assume-unchanged (lowercase) and skip-worktree (S) keep edits out of any status.
  if (/^[a-zS] /m.test(await git(path, 'ls-files', '-v'))) {
    return 'git is told to ignore changes to some of its files'
  }
  // An autostash leaves a clean status, and is lost with this directory.
  const inside = await readdir(gitDir)
  if (HALF_DONE.some((name) => inside.includes(name))) {
    return 'a merge, a rebase or the like is not finished in it'
  }
  // Last, as Orca itself refuses to remove uncommitted changes but closes all that runs there.
  return somethingOpen(selector)
}

/** `ours` are the panes about to be closed. Orca drops those it closed from both lists at once. */
async function somethingOpen(
  selector: string,
  ours: ReadonlySet<string> = new Set()
): Promise<string | null> {
  const [{ agents }, { terminals, truncated, hostScope }] = await Promise.all([
    orca(['agent', 'list', '--worktree', selector]),
    // An agent without Orca's hooks, or a person's own shell, is only in this one.
    orca(['terminal', 'list', '--worktree', selector])
  ])
  if (!Array.isArray(agents)) {
    return 'its agents could not be listed'
  }
  const isOurs = (agent: unknown): boolean =>
    isRecord(agent) && agent.state === 'done' && ours.has(addressOf(agent.paneKey))
  if (!agents.every(isOurs)) {
    return 'an agent this did not close is open in it'
  }
  // Orca names no host when it could not ask the one the workspace is on what runs there.
  const asked = isRecord(hostScope) && Array.isArray(hostScope.hostIds) ? hostScope.hostIds : []
  if (!Array.isArray(terminals) || truncated !== false || asked.length === 0) {
    return 'its terminals could not all be listed'
  }
  // Even one that ended: only that is left to see of an agent put to sleep in the middle of its work.
  return terminals.every((terminal) => ours.has(paneOf(terminal)))
    ? null
    : 'a terminal this did not close is open in it'
}

/** Judged by what was recorded, not by where the conductor's folder stands now. */
async function notMerged(
  records: Records,
  path: string,
  task: string,
  commit: string
): Promise<string | null> {
  const pr = ofKind(records, 'pr').findLast(({ unit }) => unit === task)
  if (pr) {
    const { state, headRefOid } = await pullRequestOf(path, pr.url)
    return state === 'MERGED' && headRefOid === commit
      ? null
      : `its pull request is not merged at this commit: ${pr.url}`
  }
  const merged = ofKind(records, 'merged').findLast(({ ok, tasks }) => ok && tasks.includes(task))
  const inside =
    merged !== undefined &&
    (await gitSucceeds(path, 'merge-base', '--is-ancestor', commit, merged.commit))
  return inside ? null : 'it has commits that are not merged'
}

/** Returns null only when nothing would be lost with the workspace; anything unproven is a reason. */
async function reasonToKeep(
  orchestra: Orchestra,
  records: Records,
  found: Found
): Promise<string | null> {
  const { path, task } = found
  if (isGivenUp(orchestra, records, task)) {
    // Its branch stays, so nothing it committed has to be approved or merged.
    return changedSince(found, null)
  }
  const review = reviewsOf(readReviews(orchestra.id), 'review').findLast((r) => r.task === task)
  const commit = review?.verdict === 'pass' && isPassed(records, task) ? review.commit : null
  if (commit === null) {
    return 'its work has not passed review'
  }
  return (
    (await changedSince(found, commit)) ??
    (await notMerged(records, path, task, commit)) ??
    // Again, right before the removal: looking up a pull request takes a while.
    (await changedSince(found, commit))
  )
}

/** Never forced: Orca refuses again whatever changed since the check. */
async function removeWorkspace(
  { path, selector }: Found,
  keepsBranch: boolean,
  tidied: Tidied
): Promise<void> {
  const branchToo = keepsBranch ? [] : ['--delete-branch']
  const reply = await orca(['worktree', 'rm', '--worktree', selector, ...branchToo])
  if (reply.removing === true) {
    tidied.removing.push(path)
  } else if (reply.removed === true) {
    const branch = reply.branchDeleteOutcome
    tidied.removed.push({
      workspace: path,
      branch: typeof branch === 'string' ? branch : 'unknown'
    })
  } else {
    throw new OrcaError('Orca did not confirm the removal')
  }
}

/** Returns the workspaces that must stay because of a worker this may not close, and why. */
async function closeWorkers(
  orchestra: Orchestra,
  records: Records,
  made: ReadonlyMap<string, Made>,
  tidied: Tidied
): Promise<Map<string, string>> {
  const open = openTasks(orchestra, records)
  const tasks = new Map(
    records.flatMap((record): [string, string][] =>
      record.kind === 'started' || record.kind === 'follow_up'
        ? [[record.dispatch, record.task]]
        : []
    )
  )
  const held = new Map<string, string>()
  const closedTasks = new Set<string>()
  // A task that was started again has more than one worker.
  const fail = (task: string, why: string): void => {
    if (!tidied.failed.some((one) => one.task === task)) {
      tidied.failed.push({ task, why })
    }
  }
  const leave = (task: string, workspace: string, why: string): void => {
    held.set(folderOf(workspace), why)
    fail(task, why)
  }
  const settled: Settled[] = []
  for (const row of await workersOf(orchestra.run)) {
    const id = String(row.dispatchId)
    const workspace = typeof row.workspace === 'string' ? row.workspace : ''
    const task = tasks.get(id)
    if (row.terminalState === 'released' || (task !== undefined && open.has(task))) {
      continue
    }
    if (task === undefined) {
      // Not this orchestra's to close, and removing the workspace would close it too.
      if (typeof row.terminalState === 'string') {
        held.set(folderOf(workspace), 'a worker this orchestra did not record is open in it')
      }
    } else if (SETTLED.includes(String(row.state))) {
      await showSettled(id, task, workspace).then(
        (worker) => settled.push(worker),
        (error: unknown) => leave(task, workspace, reasonOf(error))
      )
    } else {
      // Even once its task has passed it may be at something; a later tidy closes it.
      leave(task, workspace, 'its worker is still at work')
    }
  }
  const ours = new Set(settled.flatMap(({ pane, beside }) => [pane, ...beside]))
  for (const worker of settled) {
    const { id, task, workspace, handedOn } = worker
    // Its release closes nothing, and the follow-up's own row decides.
    if (handedOn) {
      continue
    }
    const isMade = made.has(folderOf(workspace))
    const stays = await reasonNotToClose(worker, isMade, ours).catch(reasonOf)
    if (stays !== null) {
      leave(task, workspace, stays)
      continue
    }
    const { closed, why } = await closeAgent(id).catch((error: unknown) => ({
      closed: false,
      why: reasonOf(error)
    }))
    if (closed) {
      closedTasks.add(task)
    }
    if (why === null) {
      continue
    }
    fail(task, why)
    // Any other agent is left to Orca, which removes nothing under one it cannot prove gone.
    if (HELD.test(why)) {
      held.set(folderOf(workspace), 'the person keeps its agent open')
    }
  }
  const failed = new Set(tidied.failed.map(({ task }) => task))
  tidied.stopped.push(...[...closedTasks].filter((task) => !failed.has(task)))
  return held
}

/** Returns why the workspace stays, or null once it is gone. */
async function settleWorkspace(
  orchestra: Orchestra,
  records: Records,
  path: string,
  made: Made,
  stays: string | undefined,
  tidied: Tidied
): Promise<string | null> {
  const now = await showWorkspace(`id:${made.workspace}`)
  if (now === null) {
    return existsSync(path) ? 'Orca does not know its folder as a workspace' : null
  }
  if (stays !== undefined) {
    return stays
  }
  if (!existsSync(path)) {
    return 'its folder cannot be read from here'
  }
  if (!isSameWorkspace(now, made)) {
    return 'it cannot be shown to be the workspace this orchestra made'
  }
  const { identity, createdAt } = now
  // Names this very workspace, so nothing that takes its path from here on is touched.
  const selector = `identity:${textField(isRecord(identity) ? identity : {}, 'key')}`
  const found = { ...made, path, selector, createdAt: Number(createdAt) }
  const why = await reasonToKeep(orchestra, records, found)
  if (why === null) {
    await removeWorkspace(found, isGivenUp(orchestra, records, made.task), tidied)
  }
  return why
}

/** Never throws: what was done before a failure is still told. */
export async function tidyUp(orchestra: Orchestra): Promise<Tidied> {
  const tidied: Tidied = { stopped: [], removed: [], removing: [], kept: [], failed: [] }
  let unseen = new Set<string>()
  try {
    const records = readDecisions(orchestra.id)
    const made = madeWorkspaces(orchestra, records)
    unseen = new Set(made.keys())
    const held = new Map([
      ...(await closeWorkers(orchestra, records, made, tidied)),
      ...(await workspacesInUse(orchestra, records))
    ])
    for (const [workspace, origin] of made) {
      const stays = held.get(workspace)
      const why = await settleWorkspace(orchestra, records, workspace, origin, stays, tidied).catch(
        reasonOf
      )
      unseen.delete(workspace)
      if (why !== null) {
        tidied.kept.push({ workspace, why })
      }
    }
  } catch (error) {
    tidied.error = reasonOf(error)
    tidied.kept.push(...[...unseen].map((workspace) => ({ workspace, why: 'not looked at' })))
  }
  return tidied
}

/** Closes what a reported orchestra left open, and removes its workspaces whose work is merged. */
export async function tidyOrchestra(orchestra: Orchestra): Promise<Tidied> {
  if (ofKind(readDecisions(orchestra.id), 'done').length === 0) {
    throw new NotNowError(`${orchestra.id} is not done yet; done tidies up by itself`)
  }
  return tidyUp(orchestra)
}
