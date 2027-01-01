import { BadInputError, NotNowError } from '../errors.ts'
import {
  appendDecision,
  currentDispatch,
  ofTask,
  readDecisions,
  workspacePath,
  type DecisionRecord
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import {
  appendReview,
  readReviews,
  reviewsOf,
  type ReviewOf,
  type ReviewRecord
} from '../records/reviews.ts'
import { headCommit } from '../run/git.ts'
import { sendToWorker } from '../run/worker-mail.ts'
import { MAIN_UNIT, unitTasks } from './final-review.ts'
import { reviewersOf } from './reviewer.ts'

function findingsText(findings: readonly string[]): string {
  return [
    '검토에서 고칠 것이 나왔다. 고치고 확인 방법을 다시 돌린 뒤 보고한다. 지적이 틀렸다고 보면 고치지 말고 근거를 보고한다.',
    ...findings.map((finding) => `- ${finding}`)
  ].join('\n')
}

/** Recorded in a review before this, as the server lets only recorded findings through. */
export async function sendBack(
  orchestra: Orchestra,
  task: string,
  findings: readonly string[]
): Promise<string> {
  const before = currentDispatch(readDecisions(orchestra.id), task)
  if (!before) {
    throw new NotNowError(`${task} has not started`)
  }
  const dispatch = await sendToWorker(
    orchestra.run,
    before,
    '검토: 고칠 것',
    findingsText(findings)
  )
  appendDecision({
    kind: 'follow_up',
    orchestra: orchestra.id,
    task,
    dispatch,
    before,
    why: 'review'
  })
  return dispatch
}

/** The last review of this task, if it asks for changes its worker was not told yet. */
export function unsentFindings(
  records: readonly DecisionRecord[],
  reviews: readonly ReviewRecord[],
  task: string
): ReviewOf<'review'> | null {
  const review = reviewsOf(reviews, 'review').findLast((one) => one.task === task)
  const acted = ofTask(records, task).some(
    (record) =>
      record.at >= (review?.at ?? '') &&
      (record.kind === 'result' ||
        record.kind === 'assign' ||
        (record.kind === 'follow_up' && record.why === 'review'))
  )
  return review?.verdict === 'fix' && !acted ? review : null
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

/** Turns a final review's findings into a review of each task they name, once. */
async function spreadFinal(orchestra: Orchestra, unit: string): Promise<string[]> {
  const reviews = readReviews(orchestra.id)
  const final = reviewsOf(reviews, 'final').findLast((one) => one.unit === unit)
  const reviewers = reviewersOf(orchestra.plan, { unit }).map(({ id }) => id)
  if (final?.verdict !== 'fix' || !reviewers.includes(final.by)) {
    return []
  }
  const byTask = findingsByTask(orchestra, unit, final.findings)
  for (const [task, findings] of byTask) {
    if (reviewsOf(reviews, 'review').some((one) => one.task === task && one.of === final.id)) {
      continue
    }
    const path = workspacePath(readDecisions(orchestra.id), task)
    appendReview({
      kind: 'review',
      orchestra: orchestra.id,
      task,
      by: final.by,
      verdict: 'fix',
      findings,
      evidence: final.evidence,
      checks: [],
      commit: path ? await headCommit(path).catch(() => null) : null,
      repeats: null,
      of: final.id
    })
  }
  return [...byTask.keys()]
}

/** Only the conductor may give a finished worker more to do, so a reviewer's findings wait here. */
export async function sendFindings(orchestra: Orchestra, reference: string): Promise<unknown> {
  const isUnit = reference === MAIN_UNIT || reviewersOf(orchestra.plan, { unit: reference }).length
  const named = isUnit ? await spreadFinal(orchestra, reference) : []
  const tasks = reference === MAIN_UNIT ? named : [reference]
  const sent: { task: string; dispatch: string }[] = []
  for (const task of tasks) {
    const review = unsentFindings(readDecisions(orchestra.id), readReviews(orchestra.id), task)
    if (review) {
      sent.push({ task, dispatch: await sendBack(orchestra, task, review.findings) })
    }
  }
  if (sent.length === 0) {
    throw new NotNowError('no findings are waiting to be sent')
  }
  return { sent, next: 'end your turn; when one reports, start-review it again' }
}
