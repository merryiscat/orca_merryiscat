import { BadInputError, NotNowError, RefusedError } from '../errors.ts'
import { Fields } from '../input/read-input.ts'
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
import { readReviews, reviewsOf, type Verdict } from '../records/reviews.ts'

/** Who judged when the task's own checks did, without a reviewer. */
export const CHECKS = 'checks'

const SEVERITIES = ['must', 'later'] as const
export type Findings = { must: string[]; later: string[] }

/** Plain text, as findings were written before they had a severity, counts as `must`. */
export function readFindings(input: Fields, verdict: Verdict): Findings {
  const items = input.records('findings').flatMap((item) => {
    if (typeof item === 'string') {
      const text = item.trim()
      // Notes on a pass never sent anything back.
      return text ? [{ severity: verdict === 'pass' ? 'later' : 'must', text }] : []
    }
    const finding = new Fields(item, ['severity', 'text'])
    return [{ severity: finding.oneOf('severity', SEVERITIES), text: finding.text('text') }]
  })
  const of = (wanted: string): string[] =>
    items.flatMap(({ severity, text }) => (severity === wanted ? [text] : []))
  const found = { must: of('must'), later: of('later') }
  if (verdict === 'pass' && found.must.length > 0) {
    throw new BadInputError('a pass has no must findings; write fix, or mark them later')
  }
  if (verdict === 'fix' && found.must.length === 0 && found.later.length > 0) {
    throw new BadInputError('a fix needs a must finding; write pass and keep these as later')
  }
  if (verdict !== 'pass' && found.must.length === 0) {
    throw new BadInputError(
      'findings must say, as must, what to change or what the person has to decide'
    )
  }
  return found
}

const FIXES_BEFORE_HELD = 3

/** Whether the work was sent back so often in a row that the conductor has to settle it. */
export function isFixedTooOften(verdicts: readonly { verdict: Verdict }[]): boolean {
  const before = verdicts.findLastIndex(({ verdict }) => verdict !== 'fix')
  return verdicts.length - 1 - before >= FIXES_BEFORE_HELD
}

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
