import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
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

const run = promisify(execFile)

type Records = readonly DecisionRecord[]
/** What the records say of a workspace this orchestra made. */
type Made = { task: string; orcaTask: string; workspace: string; instanceId?: string | null }
export type Tidied = {
  /** Tasks whose agents this closed. */
  stopped: string[]
  removed: { workspace: string; branch: string }[]
  /** Orca took these on but had not finished when it answered. */
  removing: string[]
  kept: { workspace: string; why: string }[]
  /** Agents that could not be closed. */
  failed: { task: string; why: string }[]
  /** What cut it short. Everything above still happened. */
  error?: string
}

const SETTLED = ['succeeded', 'failed', 'stopped', 'abandoned']
/** Orca's codes for an agent the person chose to keep or took over. */
const HELD = /user_kept|user_takeover|terminal_kept_open/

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

function isUnfinished(records: Records, task: string): boolean {
  return !isPassed(records, task) && ofTask(records, task).at(-1)?.kind !== 'dropped'
}

/** Tasks begun or sent back since the last report and not over yet: their workers still work. */
function openTasks(records: Records): Set<string> {
  const since = records.slice(records.findLastIndex(({ kind }) => kind === 'done') + 1)
  const begun = since.flatMap((record) =>
    record.kind === 'assign' || record.kind === 'follow_up' ? record.task : []
  )
  return new Set(begun.filter((task) => isUnfinished(records, task)))
}

/** Workspaces unfinished tasks run in, whichever task they were made for, and why each stays. */
function workspacesInUse(records: Records): Map<string, string> {
  return new Map(
    ofKind(records, 'started').flatMap(({ task, used }): [string, string][] =>
      used.workspace && isUnfinished(records, task)
        ? [[folderOf(used.workspace), `${task} uses it and is not finished`]]
        : []
    )
  )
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

/** Returns why the agent is still there, or null once it is closed. */
async function closeAgent(id: string, standing: unknown): Promise<string | null> {
  const dispatch = ['--dispatch', id]
  if (!SETTLED.includes(String(standing))) {
    const { state, alreadySettled } = await orca(['orchestration', 'worker-stop', ...dispatch])
    if (alreadySettled !== true) {
      return state === 'stopped' ? null : String(state)
    }
  }
  // worker-stop leaves the agent of a worker that already reported open; only this closes it.
  const { state, reason } = await orca(['orchestration', 'worker-release', ...dispatch])
  const closed =
    state === 'released' ||
    state === 'already_released' ||
    reason === 'no_owned_resource' ||
    reason === 'ownership_transferred'
  return closed ? null : String(reason ?? state)
}

/** Each workspace made for this orchestra, by its folder. */
function madeWorkspaces(orchestra: Orchestra, records: Records): Map<string, Made> {
  const made = new Map<string, Made>()
  for (const { id, task, orcaTask, where } of ofKind(records, 'assign')) {
    const used = ofKind(records, 'started').find(({ of }) => of === id)?.used
    if ((where !== 'new-child' && where !== 'new-top-level') || !used?.workspace) {
      continue
    }
    const path = folderOf(used.workspace)
    // The first start made it; a retry only came back to it.
    if (path !== resolve(orchestra.workspace) && !made.has(path)) {
      made.set(path, { task, orcaTask, workspace: used.workspace, instanceId: used.instanceId })
    }
  }
  return made
}

function isSameWorkspace(now: Record<string, unknown>, made: Made): boolean {
  if (made.instanceId) {
    return now.instanceId === made.instanceId
  }
  // Orca keeps which of its tasks a workspace was made for, and never hands that on with the path.
  const origin = now.orchestrationProvenance
  return isRecord(origin) && origin.taskId === made.orcaTask
}

async function pullRequestOf(path: string, url: string): Promise<Record<string, unknown>> {
  const { stdout } = await run('gh', ['pr', 'view', url, '--json', 'state,headRefOid'], {
    cwd: path,
    windowsHide: true
  })
  const reply: unknown = JSON.parse(stdout)
  return isRecord(reply) ? reply : {}
}

/** Why this folder is not, or may not stay, exactly the approved commit. */
async function changedSince(
  path: string,
  selector: string,
  commit: string
): Promise<string | null> {
  const { agents } = await orca(['agent', 'list', '--worktree', selector])
  if (!Array.isArray(agents)) {
    return 'its agents could not be listed'
  }
  // Ours are closed by now, and Orca drops an agent from the list before it says it is closed.
  if (agents.length > 0) {
    return 'an agent this did not close is open in it'
  }
  if ((await git(path, 'branch', '--show-current')) === '') {
    return 'it is not on a branch'
  }
  if ((await headCommit(path)) !== commit) {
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
  return null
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
  path: string,
  selector: string,
  task: string
): Promise<string | null> {
  const review = reviewsOf(readReviews(orchestra.id), 'review').findLast((r) => r.task === task)
  const commit = review?.verdict === 'pass' && isPassed(records, task) ? review.commit : null
  if (commit === null) {
    return 'its work has not passed review'
  }
  return (
    (await changedSince(path, selector, commit)) ??
    (await notMerged(records, path, task, commit)) ??
    // Again, right before the removal: looking up a pull request takes a while.
    (await changedSince(path, selector, commit))
  )
}

/** Never forced: Orca refuses again whatever changed since the check. */
async function removeWorkspace(path: string, selector: string, tidied: Tidied): Promise<void> {
  const reply = await orca(['worktree', 'rm', '--worktree', selector, '--delete-branch'])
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

/** Returns the workspaces that must stay because of who is still in them, and why. */
async function closeWorkers(
  orchestra: Orchestra,
  records: Records,
  tidied: Tidied
): Promise<Map<string, string>> {
  const open = openTasks(records)
  const tasks = new Map(
    records.flatMap((record): [string, string][] =>
      record.kind === 'started' || record.kind === 'follow_up'
        ? [[record.dispatch, record.task]]
        : []
    )
  )
  const held = workspacesInUse(records)
  for (const { dispatchId, state, terminalState, workspace } of await workersOf(orchestra.run)) {
    const id = String(dispatchId)
    const task = tasks.get(id)
    const hold = (why: string): unknown =>
      typeof workspace === 'string' && held.set(folderOf(workspace), why)
    if (terminalState === 'released' || (task !== undefined && open.has(task))) {
      continue
    }
    if (task === undefined) {
      // Not this orchestra's to close, and removing the workspace would close it too.
      if (typeof terminalState === 'string') {
        hold('a worker this orchestra did not record is open in it')
      }
      continue
    }
    const why = await closeAgent(id, state).catch(reasonOf)
    if (why === null) {
      if (!tidied.stopped.includes(task)) {
        tidied.stopped.push(task)
      }
      continue
    }
    tidied.failed.push({ task, why })
    // Any other agent is left to Orca, which removes nothing under one it cannot prove gone.
    if (HELD.test(why)) {
      hold('the person keeps its agent open')
    }
  }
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
  const show = ['worktree', 'show', '--worktree', `id:${made.workspace}`]
  const now = await orca(show).catch((error: unknown) => {
    if (orcaErrorOf(error).code === 'selector_not_found') {
      return null
    }
    throw error
  })
  if (now === null) {
    return existsSync(path) ? 'Orca does not know its folder as a workspace' : null
  }
  if (stays !== undefined) {
    return stays
  }
  if (!existsSync(path)) {
    return 'its folder cannot be read from here'
  }
  const { worktree } = now
  if (!isRecord(worktree) || !isSameWorkspace(worktree, made)) {
    return 'it cannot be shown to be the workspace this orchestra made'
  }
  const { identity } = worktree
  // Names this very workspace, so nothing that takes its path from here on is touched.
  const selector = `identity:${textField(isRecord(identity) ? identity : {}, 'key')}`
  const why = await reasonToKeep(orchestra, records, path, selector, made.task)
  if (why === null) {
    await removeWorkspace(path, selector, tidied)
  }
  return why
}

/** Never throws: what was done before a failure is still told. */
export async function tidyUp(orchestra: Orchestra): Promise<Tidied> {
  const tidied: Tidied = { stopped: [], removed: [], removing: [], kept: [], failed: [] }
  const unseen = new Set<string>()
  try {
    const records = readDecisions(orchestra.id)
    const made = madeWorkspaces(orchestra, records)
    for (const path of [...made.keys()].filter((path) => existsSync(path))) {
      unseen.add(path)
    }
    const held = await closeWorkers(orchestra, records, tidied)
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
