import { BadInputError, NotNowError } from '../errors.ts'
import type { Fields } from '../input/read-input.ts'
import { isIndependent, isWriter, type PlanTask } from '../plan/plan.ts'
import {
  isPassed,
  lastOf,
  ofKind,
  pickedOf,
  readDecisions,
  workspacePath
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { appendReview, readReviews, reviewsOf, VERDICTS } from '../records/reviews.ts'
import { headCommit } from '../run/git.ts'
import { isIn, recordResult } from '../run/start-task.ts'
import { requireAsked } from './reviewer.ts'
import { findingsByTask } from './send-findings.ts'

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

/** Whether the checks are on record as passed for exactly this commit. */
export function isChecked({ id }: Orchestra, unit: string, commit: string): boolean {
  return unit === MAIN_UNIT
    ? ofKind(readDecisions(id), 'merged').some((merged) => merged.ok && merged.commit === commit)
    : reviewsOf(readReviews(id), 'review').some(
        (review) => review.task === unit && review.verdict === 'pass' && review.commit === commit
      )
}

/** `caller` is the review task that runs this. The conductor names whose verdict it writes down. */
export async function finalReview(
  orchestra: Orchestra,
  unit: string,
  input: Fields,
  caller: string | null = null
): Promise<unknown> {
  const workspace = unitWorkspace(orchestra, unit)
  requireFinished(orchestra, unit)
  const commit = await headCommit(workspace)
  const by = caller ?? input.text('by')
  if (caller !== null) {
    requireAsked(orchestra, caller, { unit }, commit)
  } else if (by !== CONDUCTOR) {
    const reviewer = orchestra.plan.tasks.find(
      ({ id, kind, reviews }) => id === by && kind === 'review' && !reviews
    )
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
  if (caller !== null && verdict === 'fix') {
    findingsByTask(orchestra, unit, findings)
  }
  const final = appendReview({
    kind: 'final',
    orchestra: orchestra.id,
    unit,
    by,
    verdict,
    findings,
    evidence: input.text('evidence'),
    commit
  })
  if (caller !== null) {
    recordResult(orchestra, caller, 'succeeded', null)
  }
  return final
}
