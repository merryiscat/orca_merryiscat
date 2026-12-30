import { NotNowError } from '../errors.ts'
import { loadJevSettings } from '../judge/jev-settings.ts'
import { appendDecision, isStopped, readDecisions } from '../records/decisions.ts'
import { saveOrchestra, type Orchestra } from '../records/orchestras.ts'
import { newId } from '../records/record-files.ts'
import { createRun, currentWorkspace, isIn } from '../run/start-task.ts'
import {
  concurrentPairs,
  isWriter,
  parseAddedTasks,
  parsePlan,
  placementOf,
  type Plan,
  type PlanTask
} from './plan.ts'
import { refineOrder } from './refine-order.ts'

function describe(id: string, plan: Plan, tasks: readonly PlanTask[]): unknown[] {
  const pairs = concurrentPairs(plan.tasks)
  return tasks.map((task) => ({
    start: `${id}/${task.id}`,
    where: task.workspace ?? placementOf(plan, task),
    product: task.product,
    after: task.after,
    alongside: pairs
      .filter((pair) => pair.some((one) => one.id === task.id))
      .map(([a, b]) => (a.id === task.id ? b.id : a.id))
  }))
}

export async function savePlan(value: unknown): Promise<unknown> {
  const plan = await refineOrder(parsePlan(value), loadJevSettings())
  const workspace = await currentWorkspace()
  const run = await createRun(plan.goal)
  const id = newId('o')
  saveOrchestra({ v: 1, id, at: new Date().toISOString(), run, workspace, plan })
  return { orchestra: id, run, tasks: describe(id, plan, plan.tasks) }
}

export function addTasks(orchestra: Orchestra, value: unknown): unknown {
  const records = readDecisions(orchestra.id)
  if (isStopped(records)) {
    throw new NotNowError(`${orchestra.id} is stopped`)
  }
  const { plan } = orchestra
  const settled = plan.tasks
    .filter((task) => isWriter(task) && !task.rival && isIn(orchestra, records, task.id))
    .map(({ id }) => id)
  const tasks = parseAddedTasks(plan, value, settled)
  appendDecision({ kind: 'tasks_added', orchestra: orchestra.id, tasks })
  return describe(orchestra.id, { ...plan, tasks: [...plan.tasks, ...tasks] }, tasks)
}
