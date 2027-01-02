import { mentionedKinds } from '../mediate/ask-kinds.ts'
import { findSecret } from '../judge/secret-scan.ts'
import type { Model, TaskKind, Tier } from '../rules/assignment.ts'
import { isRecord, readTasks } from './read-tasks.ts'
import { sharedScopes } from './scope-overlap.ts'

export type ReviewTarget = { task: string } | { unit: string }
export type PlanTask = {
  id: string
  title: string
  kind: TaskKind
  goal: string
  instructions: string
  scope: string[]
  verify: string
  /** Broad checking left to the reviewer; the worker is not shown it. */
  reviewVerify?: string
  /** Commands run on the result itself before it may pass a review. */
  checks?: string[]
  after: string[]
  guess: Tier
  notes?: string
  /** Who reviews or judges; ordinary work is assigned instead. */
  seniorModel?: Model
  repo?: string
  /** An existing workspace to use instead of the one the plan would pick. */
  workspace?: string
  /** Tasks with the same product end up in one result; different ones are never merged. */
  product?: string
  /** Set on each attempt when several models try the same task. */
  rival?: string
  model?: Model
  /** Set by the orchestra on a review it made: the task, or the pull request, it judges. */
  reviews?: ReviewTarget
  /** The person's own words ordering a delete, deploy, payment or secret; checked against the request. */
  approved?: string
}
export type Plan = {
  goal: string
  criteria: string[]
  /** Commands that prove the whole result, run after every merge. */
  checks: string[]
  tasks: PlanTask[]
}

export class PlanError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(problems.join('\n'))
    this.problems = problems
  }
}

/** Every task that must finish before the given one, however far back. */
function ancestors(tasks: readonly PlanTask[]): Map<string, Set<string>> {
  const byId = new Map(tasks.map((task) => [task.id, task]))
  return new Map(
    tasks.map(({ id }) => {
      const seen = new Set<string>()
      const queue = [...(byId.get(id)?.after ?? [])]
      for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
        if (!seen.has(next)) {
          seen.add(next)
          queue.push(...(byId.get(next)?.after ?? []))
        }
      }
      return [id, seen]
    })
  )
}

export function concurrentPairs(tasks: readonly PlanTask[]): [PlanTask, PlanTask][] {
  const before = ancestors(tasks)
  return tasks.flatMap((a, i) =>
    tasks
      .slice(i + 1)
      .filter((b) => !before.get(a.id)?.has(b.id) && !before.get(b.id)?.has(a.id))
      .map((b): [PlanTask, PlanTask] => [a, b])
  )
}

function refuseSecret(raw: unknown, problems: string[]): void {
  // Task text is stored and handed to workers; a secret belongs in neither.
  const secret = findSecret(JSON.stringify(raw, null, 1).replaceAll('\\n', '\n'))
  if (secret) {
    problems.push(`the plan holds a secret (${secret}); say where it is kept instead`)
  }
}

function checkTasks(tasks: readonly PlanTask[], problems: string[]): void {
  const ids = tasks.map(({ id }) => id)
  for (const id of new Set(ids.filter((item, i) => item && ids.indexOf(item) !== i))) {
    problems.push(`${id}: id is used twice`)
  }
  const before = ancestors(tasks)
  for (const { id, after } of tasks) {
    for (const missing of after.filter((other) => !ids.includes(other))) {
      problems.push(`${id}: after names an unknown task ${missing}`)
    }
    if (before.get(id)?.has(id)) {
      problems.push(`${id}: waits for itself`)
    }
  }
  for (const [a, b] of concurrentPairs(tasks)) {
    const rivals = a.rival !== undefined && a.rival === b.rival
    const shared = a.repo === b.repo && !rivals ? sharedScopes(a.scope, b.scope) : []
    if (shared.length > 0) {
      problems.push(`${a.id} and ${b.id} would both edit: ${shared.join(', ')}`)
    }
  }
}

/** Nobody but the person can approve these, so only words they really wrote count. */
function checkApprovals(tasks: readonly PlanTask[], request: string, problems: string[]): void {
  const flat = (text: string): string => text.replace(/\s+/g, ' ')
  for (const { id, approved } of tasks) {
    if (approved && !flat(request).includes(flat(approved))) {
      problems.push(`${id}: approved is not a sentence from the request`)
    } else if (approved && mentionedKinds(approved).length === 0) {
      problems.push(`${id}: approved does not name a deletion, deployment, payment or secret`)
    }
  }
}

export function parsePlan(value: unknown, request = ''): Plan {
  const problems: string[] = []
  const raw = isRecord(value) ? value : {}
  const goal = typeof raw.goal === 'string' ? raw.goal.trim() : ''
  if (!goal) {
    problems.push('goal is missing')
  }
  const criteria = Array.isArray(raw.criteria)
    ? raw.criteria.filter((item) => typeof item === 'string' && item.trim() !== '')
    : []
  if (criteria.length === 0) {
    problems.push('criteria is empty')
  }
  const checks = Array.isArray(raw.checks)
    ? raw.checks.filter((item) => typeof item === 'string' && item.trim() !== '')
    : []
  if (checks.length === 0) {
    problems.push('checks is empty: name at least one command that proves the whole result')
  }
  const tasks = readTasks(raw.tasks, problems)
  if (tasks.length === 0) {
    problems.push('tasks is empty')
  }

  checkTasks(tasks, problems)
  checkApprovals(tasks, request, problems)
  refuseSecret(raw, problems)
  if (problems.length > 0) {
    throw new PlanError(problems)
  }
  return { goal, criteria, checks, tasks }
}

export type Placement = 'current' | 'new-child' | 'new-top-level'

export function isWriter({ kind }: PlanTask): boolean {
  return kind === 'work' || kind === 'integrate'
}

/** The product the conductor's own workspace holds; anything else stands on its own. */
export function mainProduct(plan: Plan): string | undefined {
  return plan.tasks.find((task) => task.repo === undefined)?.product
}

export function isIndependent(plan: Plan, task: PlanTask): boolean {
  return isWriter(task) && (task.repo !== undefined || task.product !== mainProduct(plan))
}

/** Never edits in the conductor's checkout: the server may be running the code that lies there. */
export function placementOf(plan: Plan, task: PlanTask): Placement {
  if (!isWriter(task)) {
    return 'current'
  }
  return isIndependent(plan, task) ? 'new-top-level' : 'new-child'
}

/** Tasks found necessary later. They wait for `settled`, whose work is already in. */
export function parseAddedTasks(
  plan: Plan,
  value: unknown,
  settled: readonly string[],
  request = ''
): PlanTask[] {
  const problems: string[] = []
  const added = readTasks(value, problems).map((task) => ({
    ...task,
    after: [...new Set([...task.after, ...settled])]
  }))
  if (added.length === 0) {
    problems.push('no tasks to add')
  }
  checkTasks([...plan.tasks, ...added], problems)
  checkApprovals(added, request, problems)
  refuseSecret(value, problems)
  if (problems.length > 0) {
    throw new PlanError(problems)
  }
  return added
}
