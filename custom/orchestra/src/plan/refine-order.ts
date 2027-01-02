import { askProbabilities } from '../judge/ask-probabilities.ts'
import type { Question } from '../judge/jev-client.ts'
import type { JevSettings } from '../judge/jev-settings.ts'
import { concurrentPairs, isWriter, type Plan, type PlanTask } from './plan.ts'

const ORDER_QUESTIONS = {
  second_needs_first: {
    type: 'noul',
    instructions: '둘째 작업은 첫째 작업이 만든 결과가 있어야 시작할 수 있는가?',
    criteria: {
      true: '둘째가 첫째에서 새로 생기는 코드, 형식, 결정을 가져다 쓴다',
      false: '둘을 동시에 시작해도 된다'
    }
  },
  first_needs_second: {
    type: 'noul',
    instructions: '첫째 작업은 둘째 작업이 만든 결과가 있어야 시작할 수 있는가?',
    criteria: {
      true: '첫째가 둘째에서 새로 생기는 코드, 형식, 결정을 가져다 쓴다',
      false: '둘을 동시에 시작해도 된다'
    }
  },
  one_result: {
    type: 'noul',
    instructions: '두 작업의 결과를 한 결과물로 합쳐야 하는가?',
    criteria: {
      true: '같은 목적의 부분이라 함께 들어가야 쓸모가 있다',
      false: '서로 다른 목적이라 따로 검토하고 따로 받아들여도 된다'
    }
  }
} as const satisfies Record<string, Question>

const YES = 0.7
const NO = 0.3
const MOST_PAIRS = 12

function reaches(tasks: readonly PlanTask[], from: string, to: string): boolean {
  const after = tasks.find(({ id }) => id === from)?.after ?? []
  return after.some((id) => id === to || reaches(tasks, id, to))
}

/** Jev may add an order or split unrelated work; it never removes what the conductor wrote. */
export async function refineOrder(plan: Plan, jev: JevSettings): Promise<Plan> {
  const pairs = concurrentPairs(plan.tasks).filter(
    ([a, b]) => isWriter(a) && isWriter(b) && !a.rival && !b.rival && a.repo === b.repo
  )
  if (pairs.length === 0 || pairs.length > MOST_PAIRS) {
    return plan
  }
  const answers = await Promise.all(
    pairs.map(async ([a, b]) => ({
      a,
      b,
      judge: await askProbabilities(
        'order',
        { first: a.goal, second: b.goal, purpose: plan.goal },
        ORDER_QUESTIONS,
        jev
      )
    }))
  )
  let tasks = plan.tasks
  const addOrder = (later: string, earlier: string): void => {
    if (!reaches(tasks, earlier, later)) {
      tasks = tasks.map((task) =>
        task.id === later ? { ...task, after: [...new Set([...task.after, earlier])] } : task
      )
    }
  }
  for (const { a, b, judge } of answers) {
    if (judge.ok && judge.p.second_needs_first >= YES) {
      addOrder(b.id, a.id)
    } else if (judge.ok && judge.p.first_needs_second >= YES) {
      addOrder(a.id, b.id)
    }
  }
  return { ...plan, tasks: splitUnrelated(tasks, answers) }
}

type PairAnswer = {
  a: PlanTask
  b: PlanTask
  judge: Awaited<ReturnType<typeof askProbabilities<keyof typeof ORDER_QUESTIONS>>>
}

/** Only when the conductor named no product and every link between two tasks is a clear no. */
function splitUnrelated(tasks: PlanTask[], answers: readonly PairAnswer[]): PlanTask[] {
  if (tasks.some(({ product }) => product !== undefined)) {
    return tasks
  }
  const apart = new Set(
    answers
      .filter(({ judge }) => judge.ok && judge.p.one_result <= NO)
      .flatMap(({ a, b }) => [`${a.id} ${b.id}`, `${b.id} ${a.id}`])
  )
  const groupOf = new Map<string, string>()
  const mark = (id: string, group: string): void => {
    if (!groupOf.has(id)) {
      groupOf.set(id, group)
      tasks
        .filter((other) => !apart.has(`${id} ${other.id}`))
        .forEach((other) => mark(other.id, group))
    }
  }
  tasks.forEach(({ id }) => mark(id, id))
  const groups = new Set(groupOf.values())
  return groups.size < 2 ? tasks : tasks.map((task) => ({ ...task, product: groupOf.get(task.id) }))
}
