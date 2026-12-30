import { readFileSync } from 'node:fs'
import { assignTask, type AssignRequest } from './assign-task.ts'
import { loadJevSettings } from './judge/jev-settings.ts'
import { ForbiddenFieldError } from './judge/outgoing-state.ts'
import { concurrentPairs, parsePlan, placementOf, PlanError, type PlanTask } from './plan/plan.ts'
import {
  loadOrchestra,
  newId,
  readDecisions,
  RecordError,
  saveOrchestra,
  type Orchestra,
  type TaskResult
} from './records/record-store.ts'
import { TIERS } from './rules/assignment.ts'
import { openConductor } from './run/open-conductor.ts'
import {
  createRun,
  currentWorkspace,
  NotNowError,
  recordResult,
  startTask
} from './run/start-task.ts'

const EXIT = { failed: 1, badInput: 2, notNow: 3, notRecorded: 4 } as const
const RESULTS: readonly TaskResult[] = ['succeeded', 'failed', 'rejected']

const USAGE = `usage:
  orchestra open <workspace> [request file]    open a conductor chat
  orchestra plan [plan file]                   check a plan and make it startable
  orchestra start <orchestra>/<task>           start one worker as assigned
  orchestra result <orchestra>/<task> <succeeded|failed|rejected>
  orchestra log <orchestra>                    decisions and results so far
  orchestra assign [task file]                 show an assignment, start nothing
A missing file means stdin.`

class BadInputError extends Error {}

function isText(value: unknown): value is string {
  return typeof value === 'string'
}

function readInput(file: string | undefined): string {
  try {
    return readFileSync(file ?? 0, 'utf8')
  } catch {
    throw new BadInputError('input could not be read')
  }
}

function readJson(file: string | undefined): unknown {
  const text = readInput(file)
  try {
    return JSON.parse(text)
  } catch {
    throw new BadInputError('input is not JSON')
  }
}

function parseAssignRequest(input: unknown): AssignRequest {
  const value: Partial<AssignRequest> = typeof input === 'object' && input !== null ? input : {}
  const { kind = 'work', summary, guess, seniorModel } = value
  if (!['work', 'integrate', 'review', 'judge'].includes(kind)) {
    throw new BadInputError('kind must be work, integrate, review or judge')
  }
  if (!guess || !TIERS.includes(guess)) {
    throw new BadInputError(`guess must be one of ${TIERS.join(', ')}`)
  }
  if (seniorModel !== undefined && !['fable', 'gpt-6.3-astra'].includes(seniorModel)) {
    throw new BadInputError('seniorModel must be fable or gpt-6.3-astra')
  }
  if (typeof summary !== 'object' || summary === null || !isText(summary.goal)) {
    throw new BadInputError('summary.goal is required')
  }
  const { scope, ...texts } = summary
  if (
    !Object.values(texts).every(isText) ||
    (scope !== undefined && !(Array.isArray(scope) && scope.every(isText)))
  ) {
    throw new BadInputError('summary fields must be text, and scope a list of paths')
  }
  return { kind, summary, guess, seniorModel }
}

function findOrchestra(id: string | undefined): Orchestra {
  const orchestra = loadOrchestra(id ?? '')
  if (!orchestra) {
    throw new BadInputError(`no orchestra ${id ?? ''}`)
  }
  return orchestra
}

function findTask(reference: string | undefined): { orchestra: Orchestra; task: PlanTask } {
  const [id, taskId] = (reference ?? '').split('/')
  const orchestra = findOrchestra(id)
  const task = orchestra.plan.tasks.find((candidate) => candidate.id === taskId)
  if (!task) {
    throw new BadInputError(`no task ${taskId ?? ''} in ${orchestra.id}`)
  }
  return { orchestra, task }
}

async function savePlan(file: string | undefined): Promise<unknown> {
  const plan = parsePlan(readJson(file))
  const workspace = await currentWorkspace()
  const run = await createRun(plan.goal)
  const orchestra: Orchestra = {
    v: 1,
    id: newId('o'),
    at: new Date().toISOString(),
    run,
    workspace,
    plan
  }
  saveOrchestra(orchestra)
  const pairs = concurrentPairs(plan.tasks)
  return {
    orchestra: orchestra.id,
    run,
    tasks: plan.tasks.map((task) => ({
      start: `${orchestra.id}/${task.id}`,
      where: task.workspace ?? placementOf(plan, task),
      after: task.after,
      alongside: pairs
        .filter((pair) => pair.includes(task))
        .map(([a, b]) => (a === task ? b.id : a.id))
    }))
  }
}

async function run([command = '', first, second, ...rest]: string[]): Promise<unknown> {
  if (rest.length > 0 || (second !== undefined && command !== 'open' && command !== 'result')) {
    throw new BadInputError(USAGE)
  }
  switch (command) {
    case 'assign':
      return assignTask(parseAssignRequest(readJson(first)), loadJevSettings())
    case 'plan':
      return savePlan(first)
    case 'start': {
      const { orchestra, task } = findTask(first)
      return startTask(orchestra, task)
    }
    case 'result': {
      const { orchestra, task } = findTask(first)
      const result = RESULTS.find((known) => known === second)
      if (!result) {
        throw new BadInputError(`result must be one of ${RESULTS.join(', ')}`)
      }
      return recordResult(orchestra, task, result)
    }
    case 'log':
      return readDecisions(findOrchestra(first).id)
    case 'open': {
      const request = first ? readInput(second).trim() : ''
      if (!first || !request) {
        throw new BadInputError(USAGE)
      }
      return openConductor(first, request)
    }
    default:
      throw new BadInputError(USAGE)
  }
}

function exitCodeOf(error: unknown): number {
  if (
    error instanceof BadInputError ||
    error instanceof ForbiddenFieldError ||
    error instanceof PlanError
  ) {
    return EXIT.badInput
  }
  if (error instanceof NotNowError) {
    return EXIT.notNow
  }
  return error instanceof RecordError ? EXIT.notRecorded : EXIT.failed
}

export async function main(argv: string[]): Promise<void> {
  try {
    process.stdout.write(`${JSON.stringify(await run(argv), null, 2)}\n`)
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : 'unexpected error'}\n`)
    process.exitCode = exitCodeOf(error)
  }
}
