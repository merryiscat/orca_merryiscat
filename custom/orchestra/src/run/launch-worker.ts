import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AssignDecision } from '../assign-task.ts'
import { NotNowError } from '../errors.ts'
import {
  appendDecision,
  isStopped,
  lastOf,
  readDecisions,
  type DecisionOf,
  type UsedAssignment
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import type { Stamped } from '../records/record-files.ts'
import type { Assignment } from '../rules/assignment.ts'
import { readSpentLimits, withinLimits } from '../rules/model-limits.ts'
import { loadSettings } from '../settings/orchestra-settings.ts'
import { isRecord, orca, textField, type OrcaResult } from './orca-command.ts'

export const HERE = ['--environment', 'local']

export type Launch = {
  orchestra: Orchestra
  task: string
  title: string
  summary: string
  brief: string
  decision: AssignDecision
  where: string
  placeArgs: string[]
  /** Set when another model must not be the stand-in, as for the second side of a debate. */
  standIn?: (rule: Assignment) => Assignment
  /** Started by a worker: Orca makes it that worker's helper, which reports to it and not to the conductor. */
  asHelper?: boolean
}

/** A failed start can still have left a worker behind; only an untouched Task proves it did not. */
async function isUntouched(run: string, orcaTask: string): Promise<boolean> {
  const reply = await orca(['orchestration', 'task-list', ...HERE, '--run', run]).catch(() => null)
  return (
    Array.isArray(reply?.tasks) &&
    reply.tasks.some((task) => isRecord(task) && task.id === orcaTask && task.status === 'ready')
  )
}

/** Orca says so itself when a refused command changed nothing. */
function changedNothing(error: unknown): boolean {
  try {
    const reply: unknown = JSON.parse(error instanceof Error ? error.message : '')
    const data = isRecord(reply) && isRecord(reply.error) ? reply.error.data : null
    return isRecord(data) && data.effectsApplied === false
  } catch {
    return false
  }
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

export async function openRule(rule: Assignment): Promise<Assignment> {
  const accounts = await orca(['account', 'list']).catch(() => null)
  const limits = readSpentLimits(accounts, Date.now(), loadSettings().pace)
  const open = withinLimits(rule, limits)
  if (open.agent === 'claude' && limits.claudeUntil !== null) {
    const until = limits.claudeUntil ? new Date(limits.claudeUntil).toISOString() : 'later'
    throw new NotNowError(`every model for this is out of its limit until ${until}`)
  }
  return open
}

export async function launchWorker(launch: Launch): Promise<Stamped & StartedEntry> {
  const { orchestra, task, decision } = launch
  const records = readDecisions(orchestra.id)
  if (isStopped(records)) {
    throw new NotNowError(`${orchestra.id} is stopped`)
  }
  const limited = await openRule(decision.rule)
  const rule = launch.standIn ? launch.standIn(limited) : limited
  const folder = await mkdtemp(join(tmpdir(), 'orchestra-'))
  try {
    const file = join(folder, 'brief.md')
    await writeFile(file, launch.brief)
    // Orca lets only the conductor make a Task ahead of its worker; a helper's comes with its start.
    const orcaTask = launch.asHelper
      ? ''
      : textField(
          await orca([
            'orchestration',
            'task-create',
            ...HERE,
            '--run',
            orchestra.run,
            '--task-title',
            launch.title,
            '--spec-file',
            file
          ]),
          'taskId'
        )
    const key = { orchestra: orchestra.id, task }
    const previous = lastOf(records, task, 'assign')
    // Written before the start, so no worker can exist without its decision.
    const assign = appendDecision({
      kind: 'assign',
      ...key,
      orcaTask,
      attempt: (previous?.attempt ?? 0) + 1,
      prev: previous?.id ?? null,
      summary: launch.summary,
      judge: decision.judge,
      guess: decision.guess,
      rule,
      where: launch.where
    })
    let receipt: OrcaResult
    let dispatch: string
    try {
      receipt = await orca([
        'orchestration',
        'worker-start',
        ...HERE,
        '--run',
        orchestra.run,
        ...(launch.asHelper
          ? ['--spec-file', file, '--task-title', launch.title]
          : ['--task', orcaTask]),
        '--agent',
        rule.agent,
        '--model',
        rule.model,
        '--effort',
        rule.effort,
        ...launch.placeArgs
      ])
      dispatch = textField(receipt, 'dispatchId')
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'unknown'
      appendDecision({
        kind: 'start_failed',
        ...key,
        of: assign.id,
        orcaTask,
        nothingStarted: launch.asHelper
          ? changedNothing(error)
          : await isUntouched(orchestra.run, orcaTask),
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

type StartedEntry = Omit<DecisionOf<'started'>, keyof Stamped>
