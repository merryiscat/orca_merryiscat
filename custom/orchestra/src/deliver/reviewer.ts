import { NotNowError, RefusedError } from '../errors.ts'
import type { Plan, PlanTask, ReviewTarget } from '../plan/plan.ts'
import {
  isPassed,
  lastOf,
  ofKind,
  ofTask,
  PROGRESS,
  readDecisions,
  type DecisionOf,
  type DecisionRecord
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { readReviews, reviewsOf } from '../records/reviews.ts'

/** The review tasks made for this target, oldest first. Only the last one is asked. */
export function reviewersOf({ tasks }: Plan, target: ReviewTarget): PlanTask[] {
  const wanted = JSON.stringify(target)
  return tasks.filter(({ reviews }) => reviews && JSON.stringify(reviews) === wanted)
}

/** Whether the conductor judged this task, or had it taken up again, after asking for this review. */
function isOvertaken(
  orchestra: string,
  records: readonly DecisionRecord[],
  task: string,
  asked: DecisionOf<'review_asked'>
): boolean {
  return (
    ofTask(records.slice(records.indexOf(asked)), task).some(({ kind }) =>
      PROGRESS.includes(kind)
    ) ||
    reviewsOf(readReviews(orchestra), 'review').some(
      (review) => review.task === task && review.at > asked.at
    )
  )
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
  if (asked && 'task' in target && isOvertaken(id, records, target.task, asked)) {
    throw new NotNowError(
      `${target.task} was judged or taken up again after this review was asked for; report just that`
    )
  }
  if (!asked || asked.commit !== commit) {
    throw new NotNowError('the work changed after this review was asked for; report just that')
  }
}

/** Whether the orchestra made this review task, dropped since or not. */
export function isMadeReviewer(records: readonly DecisionRecord[], name: string): boolean {
  return ofKind(records, 'tasks_added').some(({ tasks }) =>
    tasks.some(({ id, reviews }) => id === name && reviews)
  )
}
