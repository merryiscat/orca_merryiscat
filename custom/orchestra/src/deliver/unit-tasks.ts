import { BadInputError } from '../errors.ts'
import { isIndependent, isWriter, type PlanTask } from '../plan/plan.ts'
import { pickedOf, readDecisions } from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'

export const MAIN_UNIT = 'main'

/** The work one pull request holds, without attempts another was picked over. */
export function unitTasks({ id: orchestra, plan }: Orchestra, unit: string): PlanTask[] {
  if (unit !== MAIN_UNIT) {
    return plan.tasks.filter(({ id }) => id === unit)
  }
  const records = readDecisions(orchestra)
  return plan.tasks.filter((task) => {
    const attempts = plan.tasks.filter(({ rival }) => rival && rival === task.rival)
    const isPicked =
      pickedOf(
        records,
        attempts.map(({ id }) => id)
      ) === task.id
    return isWriter(task) && !isIndependent(plan, task) && (!task.rival || isPicked)
  })
}

/** Findings of a final review by the task that has to act on them, named in front of each. */
export function findingsByTask(
  orchestra: Orchestra,
  unit: string,
  findings: readonly string[]
): Map<string, string[]> {
  const ids = unitTasks(orchestra, unit).map(({ id }) => id)
  const [only] = ids
  if (only && ids.length === 1) {
    return new Map([[only, [...findings]]])
  }
  const byTask = new Map<string, string[]>()
  for (const finding of findings) {
    const [, id = '', text = ''] = /^([a-z0-9-]+):\s*(\S.*)$/s.exec(finding) ?? []
    if (!ids.includes(id)) {
      throw new BadInputError(
        `each finding begins with the task that has to act on it, as "<id>: ...", one of ${ids.join(', ')}: ${finding.slice(0, 80)}`
      )
    }
    byTask.set(id, [...(byTask.get(id) ?? []), text])
  }
  return byTask
}
