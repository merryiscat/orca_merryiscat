import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { promisify } from 'node:util'
import { NotNowError } from '../errors.ts'
import { isPassed, ofKind, readDecisions, type DecisionRecord } from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { git, gitSucceeds, headCommit } from './git.ts'
import { isRecord, orca, OrcaError, textField, type OrcaResult } from './orca-command.ts'

const run = promisify(execFile)

type Records = readonly DecisionRecord[]
export type Tidied = {
  /** Tasks whose agents this closed. */
  stopped: string[]
  removed: { workspace: string; branch: string }[]
  kept: { workspace: string; why: string }[]
  /** Agents that could not be closed. */
  failed: { task: string; why: string }[]
}

const SETTLED = ['succeeded', 'failed', 'stopped', 'abandoned']
/** Orca's codes for an agent the person chose to keep or took over. */
const HELD = /user_kept|user_takeover|terminal_kept_open/

function folderOf(workspace: string): string {
  // Orca names a workspace "<repo id>::<path>".
  return resolve(workspace.split('::').at(-1) ?? workspace)
}

export function reasonOf(error: unknown): string {
  const text = error instanceof Error ? error.message : 'unknown'
  try {
    const reply: unknown = JSON.parse(text)
    const told = isRecord(reply) && isRecord(reply.error) ? reply.error : {}
    if (typeof told.message === 'string') {
      return `${String(told.code)}: ${told.message}`
    }
  } catch {
    // Not every failure comes as Orca's JSON.
  }
  return text.slice(0, 500)
}

/** Tasks begun or sent back since the last report and not approved yet: their workers still work. */
function openTasks(records: Records): Set<string> {
  const since = records.slice(records.findLastIndex(({ kind }) => kind === 'done') + 1)
  const begun = since.flatMap((record) =>
    record.kind === 'assign' || record.kind === 'follow_up' ? record.task : []
  )
  return new Set(begun.filter((task) => !isPassed(records, task)))
}

/** The workers this orchestra started; others in its run are not its to close. */
async function ownWorkers(
  orchestra: Orchestra,
  records: Records
): Promise<{ task: string; worker: OrcaResult }[]> {
  const byDispatch = new Map(
    records.flatMap((record): [string, string][] =>
      record.kind === 'started' || record.kind === 'follow_up'
        ? [[record.dispatch, record.task]]
        : []
    )
  )
  const byOrcaTask = new Map(
    ofKind(records, 'assign').map(({ orcaTask, task }) => [orcaTask, task])
  )
  const found: { task: string; worker: OrcaResult }[] = []
  let page: string[] = []
  do {
    const reply = await orca([
      'orchestration',
      'worker-list',
      '--run',
      orchestra.run,
      '--limit',
      '100',
      ...page
    ])
    for (const worker of (Array.isArray(reply.workers) ? reply.workers : []).filter(isRecord)) {
      const task =
        byDispatch.get(textField(worker, 'dispatchId')) ??
        byOrcaTask.get(textField(worker, 'taskId'))
      if (task !== undefined) {
        found.push({ task, worker })
      }
    }
    page = typeof reply.nextCursor === 'string' ? ['--cursor', reply.nextCursor] : []
  } while (page.length > 0)
  return found
}

/** Returns why the agent is still there, or null once it is closed. */
async function closeAgent(worker: OrcaResult): Promise<string | null> {
  const dispatch = ['--dispatch', textField(worker, 'dispatchId')]
  if (!SETTLED.includes(String(worker.state))) {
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

/** Each workspace made for this orchestra, with the tasks that ran in it. */
function madeWorkspaces(orchestra: Orchestra, records: Records): Map<string, Set<string>> {
  const made = new Map<string, Set<string>>()
  for (const { id, task, where } of ofKind(records, 'assign')) {
    const workspace = ofKind(records, 'started').find(({ of }) => of === id)?.used.workspace
    if ((where !== 'new-child' && where !== 'new-top-level') || !workspace) {
      continue
    }
    const path = folderOf(workspace)
    if (path !== resolve(orchestra.workspace)) {
      made.set(path, (made.get(path) ?? new Set()).add(task))
    }
  }
  return made
}

async function pullRequestOf(path: string, url: string): Promise<Record<string, unknown>> {
  const { stdout } = await run('gh', ['pr', 'view', url, '--json', 'state,headRefOid'], {
    cwd: path,
    windowsHide: true
  })
  const reply: unknown = JSON.parse(stdout)
  return isRecord(reply) ? reply : {}
}

/** Returns null only when nothing would be lost with the workspace; anything unproven is a reason. */
async function reasonToKeep(
  orchestra: Orchestra,
  records: Records,
  path: string,
  tasks: ReadonlySet<string>
): Promise<string | null> {
  if ((await git(path, 'branch', '--show-current')) === '') {
    return 'it is not on a branch'
  }
  // Named outright: a person's git settings can leave new files out of the status.
  if ((await git(path, 'status', '--porcelain', '--untracked-files=normal')) !== '') {
    return 'it has uncommitted changes'
  }
  const { agents } = await orca(['agent', 'list', '--worktree', `path:${path}`])
  if (!Array.isArray(agents)) {
    return 'its agents could not be listed'
  }
  if (agents.some((agent) => !isRecord(agent) || agent.state !== 'done')) {
    return 'an agent is still at work in it'
  }
  const commit = await headCommit(path)
  const pr = ofKind(records, 'pr').findLast(({ unit }) => tasks.has(unit))
  if (pr) {
    const { state, headRefOid } = await pullRequestOf(path, pr.url)
    if (state !== 'MERGED') {
      return `its pull request is not merged: ${pr.url}`
    }
    if (headRefOid === commit) {
      return null
    }
  }
  const { workspace } = orchestra
  const merged =
    (await git(workspace, 'branch', '--show-current')) !== '' &&
    (await gitSucceeds(workspace, 'merge-base', '--is-ancestor', commit, 'HEAD'))
  return merged ? null : 'it has commits that are not merged'
}

/** Never forced: Orca refuses again whatever changed since the check. */
async function removeWorkspace(path: string): Promise<string> {
  const reply = await orca(['worktree', 'rm', '--worktree', `path:${path}`, '--delete-branch'])
  if (reply.removed !== true && reply.removing !== true) {
    throw new OrcaError('Orca did not confirm the removal')
  }
  return typeof reply.branchDeleteOutcome === 'string' ? reply.branchDeleteOutcome : 'unknown'
}

/** Closes what a reported orchestra left open, and removes its workspaces whose work is merged. */
export async function tidyOrchestra(orchestra: Orchestra): Promise<Tidied> {
  const records = readDecisions(orchestra.id)
  if (ofKind(records, 'done').length === 0) {
    throw new NotNowError(`${orchestra.id} is not done yet; done tidies up by itself`)
  }
  const open = openTasks(records)
  const stopped = new Set<string>()
  const held = new Set<string>()
  const tidied: Tidied = { stopped: [], removed: [], kept: [], failed: [] }
  for (const { task, worker } of await ownWorkers(orchestra, records)) {
    if (open.has(task) || worker.terminalState === 'released') {
      continue
    }
    const why = await closeAgent(worker).catch(reasonOf)
    if (why === null) {
      stopped.add(task)
      continue
    }
    tidied.failed.push({ task, why })
    // Any other agent is left to Orca, which removes nothing under one it cannot prove gone.
    if (HELD.test(why) && typeof worker.workspace === 'string') {
      held.add(folderOf(worker.workspace))
    }
  }
  tidied.stopped = [...stopped]

  for (const [workspace, tasks] of madeWorkspaces(orchestra, records)) {
    const keep = (why: string): number => tidied.kept.push({ workspace, why })
    if (!existsSync(workspace)) {
      const known = await orca(['worktree', 'show', '--worktree', `path:${workspace}`]).catch(
        () => null
      )
      if (known) {
        keep('its folder cannot be read from here')
      }
    } else if ([...tasks].some((task) => open.has(task))) {
      keep('its task is not finished')
    } else if (held.has(workspace)) {
      keep('the person keeps its agent open')
    } else {
      const why = await reasonToKeep(orchestra, records, workspace, tasks).catch(reasonOf)
      if (why !== null) {
        keep(why)
        continue
      }
      await removeWorkspace(workspace).then(
        (branch) => tidied.removed.push({ workspace, branch }),
        (error: unknown) => keep(reasonOf(error))
      )
    }
  }
  return tidied
}
