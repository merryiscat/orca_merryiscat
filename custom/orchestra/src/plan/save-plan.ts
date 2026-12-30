import { BadInputError, NotNowError } from '../errors.ts'
import { loadJevSettings } from '../judge/jev-settings.ts'
import { appendDecision, isStopped, readDecisions } from '../records/decisions.ts'
import { requestText, saveOrchestra, type Orchestra } from '../records/orchestras.ts'
import { newId } from '../records/record-files.ts'
import { orca } from '../run/orca-command.ts'
import { createRun, currentWorkspace, HERE_NAME, isIn } from '../run/start-task.ts'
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

/** A name Orca cannot resolve would only fail once the worker is due. */
async function checkWorkspaces(tasks: readonly PlanTask[]): Promise<void> {
  for (const { id, workspace } of tasks) {
    if (workspace && workspace !== HERE_NAME) {
      await orca(['worktree', 'show', '--worktree', workspace]).catch(() => {
        throw new BadInputError(
          `${id}: Orca cannot tell which workspace ${workspace} is; use "${HERE_NAME}", path:<folder> or id:<id>`
        )
      })
    }
  }
}

export async function savePlan(value: unknown): Promise<unknown> {
  const named =
    typeof value === 'object' && value !== null && 'request' in value ? value.request : null
  const request = typeof named === 'string' ? named : undefined
  const plan = await refineOrder(parsePlan(value, requestText(request)), loadJevSettings())
  await checkWorkspaces(plan.tasks)
  const workspace = await currentWorkspace()
  const run = await createRun(plan.goal)
  const id = newId('o')
  saveOrchestra({ v: 1, id, at: new Date().toISOString(), run, workspace, plan, request })
  return { orchestra: id, run, tasks: describe(id, plan, plan.tasks) }
}

export async function addTasks(orchestra: Orchestra, value: unknown): Promise<unknown> {
  const records = readDecisions(orchestra.id)
  if (isStopped(records)) {
    throw new NotNowError(`${orchestra.id} is stopped`)
  }
  const { plan } = orchestra
  const settled = plan.tasks
    .filter((task) => isWriter(task) && !task.rival && isIn(orchestra, records, task.id))
    .map(({ id }) => id)
  const tasks = parseAddedTasks(plan, value, settled, requestText(orchestra.request))
  await checkWorkspaces(tasks)
  appendDecision({ kind: 'tasks_added', orchestra: orchestra.id, tasks })
  return describe(orchestra.id, { ...plan, tasks: [...plan.tasks, ...tasks] }, tasks)
}
