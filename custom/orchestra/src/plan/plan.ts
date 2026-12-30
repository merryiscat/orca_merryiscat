import { findSecret } from '../judge/secret-scan.ts'
import {
  SENIOR_MODELS,
  TIERS,
  type SeniorModel,
  type TaskKind,
  type Tier
} from '../rules/assignment.ts'
import { normalizeScope, sharedScopes } from './scope-overlap.ts'

export type PlanTask = {
  id: string
  title: string
  kind: TaskKind
  goal: string
  instructions: string
  scope: string[]
  verify: string
  after: string[]
  guess: Tier
  notes?: string
  /** Who reviews or judges; ordinary work is assigned instead. */
  seniorModel?: SeniorModel
  repo?: string
  /** An existing workspace to use instead of the one the plan would pick. */
  workspace?: string
}
export type Plan = { goal: string; criteria: string[]; tasks: PlanTask[] }

export class PlanError extends Error {
  readonly problems: string[]
  constructor(problems: string[]) {
    super(problems.join('\n'))
    this.problems = problems
  }
}

const KINDS: readonly TaskKind[] = ['work', 'integrate', 'review', 'judge']
const TASK_FIELDS = new Set([
  'id',
  'title',
  'kind',
  'goal',
  'instructions',
  'scope',
  'verify',
  'after',
  'guess',
  'notes',
  'seniorModel',
  'repo',
  'workspace'
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readTask(value: unknown, position: number, problems: string[]): PlanTask {
  const raw = isRecord(value) ? value : {}
  const id = typeof raw.id === 'string' && /^[a-z0-9][a-z0-9-]{0,30}$/.test(raw.id) ? raw.id : ''
  const at = id || `tasks[${position}]`
  const problem = (text: string): void => void problems.push(`${at}: ${text}`)
  if (!id) {
    problem('id must be lowercase letters, digits and dashes')
  }
  const text = (name: string): string => {
    const field = raw[name]
    if (typeof field === 'string' && field.trim() !== '') {
      return field.trim()
    }
    problem(`${name} is missing`)
    return ''
  }
  const optional = (name: string): string | undefined =>
    raw[name] === undefined ? undefined : text(name)
  const list = (name: string): string[] => {
    const field = raw[name]
    if (Array.isArray(field) && field.every((item) => typeof item === 'string')) {
      return field
    }
    problem(`${name} must be a list of text`)
    return []
  }

  for (const name of Object.keys(raw).filter((key) => !TASK_FIELDS.has(key))) {
    problem(`unknown field ${name}`)
  }
  const kind = KINDS.find((known) => known === (raw.kind ?? 'work'))
  const guess = TIERS.find((known) => known === raw.guess)
  if (!kind) {
    problem(`kind must be one of ${KINDS.join(', ')}`)
  }
  if (!guess) {
    problem(`guess must be one of ${TIERS.join(', ')}`)
  }
  const seniorModel = SENIOR_MODELS.find((known) => known === raw.seniorModel)
  if (raw.seniorModel !== undefined && (!seniorModel || kind === 'work')) {
    problem(`seniorModel is only for integrate, review and judge: ${SENIOR_MODELS.join(', ')}`)
  }
  const entries = list('scope')
  // Reviews and judgements change nothing, so only they may leave the scope empty.
  if (entries.length === 0 && (kind === 'work' || kind === 'integrate')) {
    problem('scope is empty')
  }
  const scope = entries.flatMap((entry) => {
    const path = normalizeScope(entry)
    if (path === null) {
      problem(`scope ${JSON.stringify(entry)} is not a path inside the repository`)
    }
    return path ?? []
  })
  return {
    id,
    title: text('title'),
    kind: kind ?? 'work',
    goal: text('goal'),
    instructions: text('instructions'),
    scope,
    verify: text('verify'),
    after: list('after'),
    guess: guess ?? 'normal',
    notes: optional('notes'),
    seniorModel,
    repo: optional('repo'),
    workspace: optional('workspace')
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

export function parsePlan(value: unknown): Plan {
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
  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks.map((task, i) => readTask(task, i, problems))
    : []
  if (tasks.length === 0) {
    problems.push('tasks is empty')
  }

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
    const shared = a.repo === b.repo ? sharedScopes(a.scope, b.scope) : []
    if (shared.length > 0) {
      problems.push(`${a.id} and ${b.id} would both edit: ${shared.join(', ')}`)
    }
  }
  // Task text is stored and handed to workers; a secret belongs in neither.
  const secret = findSecret(JSON.stringify(raw, null, 1).replaceAll('\\n', '\n'))
  if (secret) {
    problems.push(`the plan holds a secret (${secret}); say where it is kept instead`)
  }
  if (problems.length > 0) {
    throw new PlanError(problems)
  }
  return { goal, criteria, tasks }
}

/** Work that never overlaps in time shares the conductor's checkout; the rest gets its own. */
export function placementOf(plan: Plan, task: PlanTask): 'current' | 'new-child' {
  const readsOnly = task.kind === 'review' || task.kind === 'judge'
  const writers = concurrentPairs(plan.tasks).filter((pair) =>
    pair.every(({ kind }) => kind === 'work' || kind === 'integrate')
  )
  const sharesTime = writers.some((pair) => pair.some(({ id }) => id === task.id))
  return !readsOnly && (sharesTime || task.repo !== undefined) ? 'new-child' : 'current'
}
