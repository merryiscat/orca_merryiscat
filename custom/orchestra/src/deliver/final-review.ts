import { BadInputError, NotNowError } from '../errors.ts'
import type { Fields } from '../input/read-input.ts'
import { isIndependent, isWriter } from '../plan/plan.ts'
import { isPassed, lastOf, readDecisions, workspacePath } from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { appendReview, VERDICTS } from '../records/reviews.ts'
import { headCommit } from '../run/git.ts'
import { isIn } from '../run/start-task.ts'

export const MAIN_UNIT = 'main'
export const CONDUCTOR = 'conductor'

/** Where one pull request's result lives: the conductor's workspace, or an independent task's. */
export function unitWorkspace(orchestra: Orchestra, unit: string): string {
  if (unit === MAIN_UNIT) {
    return orchestra.workspace
  }
  const task = orchestra.plan.tasks.find(({ id }) => id === unit)
  const path = task ? workspacePath(readDecisions(orchestra.id), unit) : null
  if (!task || !isIndependent(orchestra.plan, task) || !path) {
    throw new BadInputError(`${unit} is not ${MAIN_UNIT} or a started independent task`)
  }
  return path
}

export function requireFinished(orchestra: Orchestra, unit: string): void {
  const { plan } = orchestra
  const records = readDecisions(orchestra.id)
  const open = plan.tasks.filter((task) =>
    unit === MAIN_UNIT
      ? isWriter(task) &&
        !task.rival &&
        !isIndependent(plan, task) &&
        !isIn(orchestra, records, task.id)
      : task.id === unit && !isPassed(records, task.id)
  )
  if (open.length > 0) {
    throw new NotNowError(`not finished: ${open.map(({ id }) => id).join(', ')}`)
  }
}

export async function finalReview(
  orchestra: Orchestra,
  unit: string,
  input: Fields
): Promise<unknown> {
  const workspace = unitWorkspace(orchestra, unit)
  requireFinished(orchestra, unit)
  const by = input.text('by')
  if (by !== CONDUCTOR) {
    const reviewer = orchestra.plan.tasks.find(({ id, kind }) => id === by && kind === 'review')
    const records = readDecisions(orchestra.id)
    if (!reviewer || lastOf(records, by, 'result')?.result !== 'succeeded') {
      throw new BadInputError(`by must be ${CONDUCTOR} or a finished review task`)
    }
  }
  const verdict = input.oneOf('verdict', VERDICTS)
  const findings = input.list('findings')
  if (verdict !== 'pass' && findings.length === 0) {
    throw new BadInputError('findings are missing')
  }
  return appendReview({
    kind: 'final',
    orchestra: orchestra.id,
    unit,
    by,
    verdict,
    findings,
    evidence: input.text('evidence'),
    commit: await headCommit(workspace)
  })
}
