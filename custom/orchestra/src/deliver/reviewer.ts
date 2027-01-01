import { NotNowError, RefusedError } from '../errors.ts'
import type { Plan, PlanTask, ReviewTarget } from '../plan/plan.ts'
import { isPassed, lastOf, readDecisions } from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'

/** The review tasks made for this target, oldest first. Only the last one is asked. */
export function reviewersOf({ tasks }: Plan, target: ReviewTarget): PlanTask[] {
  const wanted = JSON.stringify(target)
  return tasks.filter(({ reviews }) => reviews && JSON.stringify(reviews) === wanted)
}

/** A worker judges only what it was asked to, once, and as it stood when it was asked. */
export function requireAsked(
  { id, plan }: Orchestra,
  caller: string,
  target: ReviewTarget,
  commit: string | null
): void {
  const records = readDecisions(id)
  if (reviewersOf(plan, target).at(-1)?.id !== caller) {
    throw new RefusedError(`${caller} was not asked for this review`)
  }
  if (isPassed(records, caller)) {
    throw new NotNowError(`${caller} has already given its verdict`)
  }
  const asked = lastOf(records, caller, 'review_asked')
  if (!asked || asked.commit !== commit) {
    throw new NotNowError('the work changed after this review was asked for; report just that')
  }
}
