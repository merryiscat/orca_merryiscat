import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { assignTask } from '../assign-task.ts'
import { loadJevSettings } from '../judge/jev-settings.ts'
import { placementOf, type PlanTask } from '../plan/plan.ts'
import {
  appendDecision,
  readDecisions,
  type DecisionRecord,
  type Orchestra,
  type TaskResult,
  type UsedAssignment
} from '../records/record-store.ts'
import { readSpentLimits, withinLimits } from '../rules/model-limits.ts'
import { isRecord, orca, OrcaError, textField, type OrcaResult } from './orca-command.ts'
import { workerBrief } from './worker-brief.ts'

const git = promisify(execFile)
const HERE = ['--environment', 'local']

/** The step is valid but not now: something else has to happen first. */
export class NotNowError extends Error {}

function lastOf<K extends DecisionRecord['kind']>(
  records: readonly DecisionRecord[],
  task: string,
  kind: K
): Extract<DecisionRecord, { kind: K }> | undefined {
  return records
    .filter((record): record is Extract<DecisionRecord, { kind: K }> => record.kind === kind)
    .findLast((record) => record.task === task)
}

function requireReady(records: readonly DecisionRecord[], task: PlanTask): void {
  const assign = lastOf(records, task.id, 'assign')
  const failure = lastOf(records, task.id, 'start_failed')
  if (assign && failure?.of !== assign.id) {
    throw new NotNowError(`${task.id} was already started (${assign.id})`)
  }
  if (failure && !failure.nothingStarted) {
    throw new NotNowError(`${task.id} may have a worker already; look at ${failure.orcaTask} first`)
  }
  const waiting = task.after.filter((id) => lastOf(records, id, 'result')?.result !== 'succeeded')
  if (waiting.length > 0) {
    throw new NotNowError(`${task.id} waits for: ${waiting.join(', ')}`)
  }
}

async function baseBranch(workspace: string): Promise<string> {
  const read = async (...args: string[]): Promise<string> =>
    (await git('git', ['-C', workspace, ...args], { windowsHide: true })).stdout.trim()
  if ((await read('status', '--porcelain')) !== '') {
    throw new NotNowError('commit first: a new workspace starts from the last commit')
  }
  return (await read('branch', '--show-current')) || read('rev-parse', 'HEAD')
}

/** A failed start can still have left a worker behind; only an untouched Task proves it did not. */
async function isUntouched(run: string, orcaTask: string): Promise<boolean> {
  const reply = await orca(['orchestration', 'task-list', ...HERE, '--run', run]).catch(() => null)
  return (
    Array.isArray(reply?.tasks) &&
    reply.tasks.some((task) => isRecord(task) && task.id === orcaTask && task.status === 'ready')
  )
}

function used(receipt: OrcaResult, shown: OrcaResult | null): UsedAssignment {
  const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)
  const projection = isRecord(shown?.projection) ? shown.projection : {}
  const provider = isRecord(projection.provider) ? projection.provider : {}
  return {
    agent: textField(receipt, 'agent'),
    model: text(receipt.model),
    effort: text(receipt.effort),
    workspace: text(receipt.workspace),
    providerModel: text(provider.model)
  }
}

export async function startTask(orchestra: Orchestra, task: PlanTask): Promise<DecisionRecord> {
  const records = readDecisions(orchestra.id)
  requireReady(records, task)
  const previous = lastOf(records, task.id, 'assign')
  const attempt = (previous?.attempt ?? 0) + 1
  const place = task.workspace ?? placementOf(orchestra.plan, task)
  const placeArgs =
    place === 'new-child'
      ? [
          '--worktree',
          'new-child',
          '--name',
          `${task.id}-${orchestra.id.slice(-4)}-${attempt}`,
          ...(task.repo
            ? ['--repo', task.repo]
            : ['--base-branch', await baseBranch(orchestra.workspace)]),
          '--setup',
          'run'
        ]
      : ['--worktree', place === 'current' ? `path:${orchestra.workspace}` : place]

  const { goal, scope, verify, notes } = task
  const decision = await assignTask(
    {
      kind: task.kind,
      guess: task.guess,
      seniorModel: task.seniorModel,
      summary: { goal, scope, verify, notes }
    },
    loadJevSettings()
  )

  const accounts = await orca(['account', 'list']).catch(() => null)
  const rule = withinLimits(decision.rule, readSpentLimits(accounts))

  const folder = await mkdtemp(join(tmpdir(), 'orchestra-'))
  try {
    const brief = join(folder, 'brief.md')
    await writeFile(brief, workerBrief(orchestra.plan, task, place === 'new-child'))
    const created = await orca([
      'orchestration',
      'task-create',
      ...HERE,
      '--run',
      orchestra.run,
      '--task-title',
      task.title,
      '--spec-file',
      brief
    ])
    const orcaTask = textField(created, 'taskId')
    const key = { orchestra: orchestra.id, task: task.id }
    // Written before the start, so no worker can exist without its decision.
    const assign = appendDecision({
      kind: 'assign',
      ...key,
      orcaTask,
      attempt,
      prev: previous?.id ?? null,
      summary: goal,
      ...decision,
      rule,
      where: place
    })
    const { agent, model, effort } = rule
    let receipt: OrcaResult
    let dispatch: string
    try {
      receipt = await orca([
        'orchestration',
        'worker-start',
        ...HERE,
        '--run',
        orchestra.run,
        '--task',
        orcaTask,
        '--agent',
        agent,
        '--model',
        model,
        '--effort',
        effort,
        ...placeArgs
      ])
      dispatch = textField(receipt, 'dispatchId')
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'unknown'
      appendDecision({
        kind: 'start_failed',
        ...key,
        of: assign.id,
        orcaTask,
        nothingStarted: await isUntouched(orchestra.run, orcaTask),
        detail: detail.slice(0, 500)
      })
      throw error
    }
    const shown = await orca([
      'orchestration',
      'worker-show',
      '--dispatch',
      dispatch,
      '--full'
    ]).catch(() => null)
    return appendDecision({
      kind: 'started',
      ...key,
      of: assign.id,
      dispatch,
      used: used(receipt, shown)
    })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

export function recordResult(
  orchestra: Orchestra,
  task: PlanTask,
  result: TaskResult
): DecisionRecord {
  const records = readDecisions(orchestra.id)
  const started = lastOf(records, task.id, 'started')
  if (!started) {
    throw new NotNowError(`${task.id} has not started`)
  }
  const earlier = lastOf(records, task.id, 'result')
  if (earlier?.of === started.of && earlier.result === result) {
    return earlier
  }
  return appendDecision({
    kind: 'result',
    orchestra: orchestra.id,
    task: task.id,
    of: started.of,
    result,
    seconds: Math.round((Date.now() - Date.parse(started.at)) / 1000)
  })
}

export async function createRun(objective: string): Promise<string> {
  return textField(
    await orca(['orchestration', 'run-create', ...HERE, '--objective', objective]),
    'runId'
  )
}

export async function currentWorkspace(): Promise<string> {
  const { worktree } = await orca(['worktree', 'current'])
  if (!isRecord(worktree)) {
    throw new OrcaError('not inside an Orca workspace')
  }
  return textField(worktree, 'path')
}
