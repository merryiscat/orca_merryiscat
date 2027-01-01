import { CONDUCTOR } from '../deliver/final-review.ts'
import { reviewersOf } from '../deliver/reviewer.ts'
import { NotNowError } from '../errors.ts'
import type { Fields } from '../input/read-input.ts'
import type { PlanTask } from '../plan/plan.ts'
import {
  appendDecision,
  isPassed,
  lastOf,
  readDecisions,
  type DecisionRecord
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { readReviews, reviewsOf } from '../records/reviews.ts'
import { tidyUp, type Tidied } from './tidy-workers.ts'

/** Orca draws this block as the report card, with the pull requests and answers from the records. */
function reportBlock(orchestra: string, done: string): string {
  return ['```orchestra-report', `${orchestra}/${done}`, '```'].join('\n')
}

/** A review nobody waits for any more, though its reviewer never gave a verdict. */
function isMoot(
  { id: orchestra, plan }: Orchestra,
  records: readonly DecisionRecord[],
  { id, reviews }: PlanTask
): boolean {
  if (!reviews) {
    return false
  }
  // The task it looks at is itself open until someone passes it.
  if ('task' in reviews) {
    return true
  }
  const asked = lastOf(records, id, 'review_asked')?.at ?? ''
  const isJudged = reviewsOf(readReviews(orchestra), 'final').some(
    ({ unit, by, verdict, at }) =>
      unit === reviews.unit && by === CONDUCTOR && verdict === 'pass' && at > asked
  )
  return isJudged || reviewersOf(plan, reviews).at(-1)?.id !== id
}

/** Marks the end the person is told about, then tidies up. */
export async function finishOrchestra(
  orchestra: Orchestra,
  input: Fields
): Promise<{ report: string; tidied: Tidied; next: string }> {
  const summary = input.text('summary')
  const checked = input.list('checked')
  const left = input.optional('left')
  const records = readDecisions(orchestra.id)
  // Attempts that lost a comparison never pass.
  const open = orchestra.plan.tasks.filter(
    (task) => !task.rival && !isPassed(records, task.id) && !isMoot(orchestra, records, task)
  )
  if (open.length > 0 && !left) {
    throw new NotNowError(
      `not finished: ${open.map(({ id }) => id).join(', ')}; say what is left and why in left`
    )
  }
  const { id } = appendDecision({
    kind: 'done',
    orchestra: orchestra.id,
    summary,
    checked,
    left
  })
  const tidied = await tidyUp(orchestra)
  return { report: reportBlock(orchestra.id, id), tidied, next: 'put report in this chat as it is' }
}
