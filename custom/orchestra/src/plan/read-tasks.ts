import { isModel, MODELS, TIERS, type TaskKind } from '../rules/assignment.ts'
import type { PlanTask } from './plan.ts'
import { normalizeScope } from './scope-overlap.ts'

const KINDS: readonly TaskKind[] = ['work', 'integrate', 'review', 'judge']
const TASK_FIELDS = new Set([
  'id',
  'title',
  'kind',
  'goal',
  'instructions',
  'scope',
  'verify',
  'reviewVerify',
  'after',
  'guess',
  'notes',
  'seniorModel',
  'repo',
  'workspace',
  'product',
  'tryWith',
  'checks',
  'approved'
])

export function isRecord(value: unknown): value is Record<string, unknown> {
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
  const seniorModel = MODELS.find((known) => known === raw.seniorModel)
  if (raw.seniorModel !== undefined && (!seniorModel || kind === 'work')) {
    problem(`seniorModel is only for integrate, review and judge: ${MODELS.join(', ')}`)
  }
  if (raw.reviewVerify !== undefined && (kind === 'review' || kind === 'judge')) {
    problem('reviewVerify is only for work and integrate: nobody reviews the others')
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
    reviewVerify: optional('reviewVerify'),
    after: list('after'),
    guess: guess ?? 'normal',
    notes: optional('notes'),
    seniorModel,
    repo: optional('repo'),
    workspace: optional('workspace'),
    product: optional('product'),
    approved: optional('approved'),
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

export function readTasks(value: unknown, problems: string[]): PlanTask[] {
  const list: unknown[] = Array.isArray(value) ? value : []
  return list.flatMap((raw, i) =>
    expandRivals(readTask(raw, i, problems), isRecord(raw) ? raw.tryWith : undefined, problems)
  )
}
