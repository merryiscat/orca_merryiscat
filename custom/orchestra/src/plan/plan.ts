import { findSecret } from '../judge/secret-scan.ts'
import {
  isModel,
  SENIOR_MODELS,
  TIERS,
  type Model,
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
  /** Commands run on the result itself before it may pass a review. */
  checks?: string[]
  after: string[]
  guess: Tier
  notes?: string
  /** Who reviews or judges; ordinary work is assigned instead. */
  seniorModel?: SeniorModel
  repo?: string
  /** An existing workspace to use instead of the one the plan would pick. */
  workspace?: string
  /** Tasks with the same product end up in one result; different ones are never merged. */
  product?: string
  /** Set on each attempt when several models try the same task. */
  rival?: string
  model?: Model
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
  'workspace',
  'product',
  'tryWith',
  'checks'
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
    workspace: optional('workspace'),
    product: optional('product'),
    checks: raw.checks === undefined ? undefined : list('checks')
  }
}

/** One task tried by several models becomes one attempt per model and a task that picks. */
function expandRivals(task: PlanTask, models: unknown, problems: string[]): PlanTask[] {
  if (models === undefined) {
    return [task]
  }
  const asked: unknown[] = Array.isArray(models) ? models : []
  const named = asked.filter(isModel)
  if (task.kind !== 'work' || named.length < 2 || new Set(named).size !== asked.length) {
    problems.push(`${task.id}: tryWith needs two or more different models, for ordinary work`)
    return [task]
  }
  const attempts = named.map((model, i) => ({
    ...task,
    id: `${task.id}-${i + 1}`,
    rival: task.id,
    model
  }))
  return [
    ...attempts,
    {
      id: task.id,
      title: `${task.title}: 하나 고르기`,
      kind: 'judge',
      goal: `같은 과제의 결과 ${attempts.length}개를 견줘 하나를 고른다`,
      instructions: `과제: ${task.goal}\n\n결과마다 변경 내용을 읽고 확인 방법을 돌려 견준다. 고른 것의 번호와 까닭, 고르지 않은 것의 모자란 점을 보고한다.`,
      scope: [],
      verify: task.verify,
      after: attempts.map(({ id }) => id),
      guess: task.guess,
      repo: task.repo,
      product: task.product
    }
  ]
}

function readTasks(value: unknown, problems: string[]): PlanTask[] {
  const list: unknown[] = Array.isArray(value) ? value : []
  return list.flatMap((raw, i) =>
    expandRivals(readTask(raw, i, problems), isRecord(raw) ? raw.tryWith : undefined, problems)
  )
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

/** Work that never overlaps in time shares the conductor's checkout; the rest gets its own. */
export function placementOf(plan: Plan, task: PlanTask): Placement {
  if (!isWriter(task)) {
    return 'current'
  }
  if (isIndependent(plan, task)) {
    return 'new-top-level'
  }
  const sharesTime = concurrentPairs(plan.tasks).some(
    (pair) => pair.every(isWriter) && pair.some(({ id }) => id === task.id)
  )
  return sharesTime ? 'new-child' : 'current'
}

/** Tasks found necessary later. They wait for `settled`, whose work is already in. */
export function parseAddedTasks(
  plan: Plan,
  value: unknown,
  settled: readonly string[]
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
  refuseSecret(value, problems)
  if (problems.length > 0) {
    throw new PlanError(problems)
  }
  return added
}
