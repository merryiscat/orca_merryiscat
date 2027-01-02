import { BadInputError, NotNowError } from '../errors.ts'
import {
  appendDecision,
  currentDispatch,
  lastOf,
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
import { COMMAND } from '../run/worker-brief.ts'
import { sendToWorker } from '../run/worker-mail.ts'
import { finalsNow, MAIN_UNIT, unitTasks } from './final-review.ts'
import { CHECKS, isFixedTooOften, isMadeReviewer, reviewersOf, type Findings } from './reviewer.ts'

/** Also what a worker reads that was started before it could hand work in itself. */
function findingsText(reference: string, { must, later }: Findings): string {
  return [
    `검토에서 고칠 것이 나왔다. 고치고 확인 방법을 다시 돌린 뒤(네 브랜치에서 일했으면 커밋까지 하고) \`${COMMAND} submit ${reference}\`를 부른다. 검토가 이어서 돌고, 답의 \`next\`대로 한다. worker_done은 통과했다고 나올 때 한 번만 보낸다. 지적이 틀렸다고 보면 고치지 말고 근거를 들어 \`ask\`로 묻는다.`,
    '## must: 고칠 것',
    ...must.map((finding) => `- ${finding}`),
    ...(later.length > 0
      ? ['## later: 고치지 않아도 되는 것', ...later.map((finding) => `- ${finding}`)]
      : [])
  ].join('\n')
}

/** The worker told what to change hands its work in again by itself. */
export const AFTER_SENT = 'end your turn; each hands its work in again and reports once it passed'

/** Recorded in a review before this, as the server lets only recorded findings through. */
export async function sendBack(
  orchestra: Orchestra,
  task: string,
  findings: Findings
): Promise<string> {
  const before = currentDispatch(readDecisions(orchestra.id), task)
  if (!before) {
    throw new NotNowError(`${task} has not started`)
  }
  const dispatch = await sendToWorker(
    orchestra.run,
    before,
    '검토: 고칠 것',
    findingsText(`${orchestra.id}/${task}`, findings)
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

/** Whether the last findings wait for the conductor. What the conductor wrote is its decision. */
export function isHeld(
  records: readonly DecisionRecord[],
  reviews: readonly ReviewRecord[],
  task: string
): boolean {
  const since = lastOf(records, task, 'started')?.at ?? ''
  const judged = reviewsOf(reviews, 'review').filter((one) => one.task === task && one.at > since)
  const by = judged.at(-1)?.by ?? ''
  return isFixedTooOften(judged) && (by === CHECKS || isMadeReviewer(records, by))
}

export function heldError(orchestra: string, task: string): NotNowError {
  const reference = `${orchestra}/${task}`
  return new NotNowError(
    `${task} was sent back too often, so this is not sent: you decide. Read only what is in dispute, then run review ${reference} yourself with pass (what is left as later) or fix (sent once more), or start it again after result ${reference} failed "<reason>"`
  )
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

/** Turns a final review's findings into a review of each task that must act on them, once. */
async function spreadFinal(orchestra: Orchestra, unit: string): Promise<string[]> {
  const reviews = readReviews(orchestra.id)
  const final = reviewsOf(reviews, 'final').findLast((one) => one.unit === unit)
  const reviewers = reviewersOf(orchestra.plan, { unit }).map(({ id }) => id)
  if (final?.verdict !== 'fix' || !reviewers.includes(final.by)) {
    return []
  }
  const byTask = findingsByTask(orchestra, unit, final.findings)
  const laterByTask = findingsByTask(orchestra, unit, final.later ?? [])
  // Told already, or judged anew since.
  const judged = new Set(
    reviewsOf(reviews.slice(reviews.indexOf(final)), 'review').map(({ task }) => task)
  )
  const untold = [...byTask].filter(([task]) => !judged.has(task))
  if (untold.length > 0 && isFixedTooOften(finalsNow(orchestra, unit))) {
    const reference = unit === MAIN_UNIT ? orchestra.id : `${orchestra.id}/${unit}`
    throw new NotNowError(
      `the whole was sent back too often, so this is not sent: you decide. Read only what is in dispute, then run final ${reference} yourself with by conductor and pass (what is left as later), or review ${orchestra.id}/<task> with fix for what has to change`
    )
  }
  for (const [task, findings] of untold) {
    const path = workspacePath(readDecisions(orchestra.id), task)
    appendReview({
      kind: 'review',
      orchestra: orchestra.id,
      task,
      by: final.by,
      verdict: 'fix',
      findings,
      later: laterByTask.get(task) ?? [],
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
    const records = readDecisions(orchestra.id)
    const reviews = readReviews(orchestra.id)
    const review = unsentFindings(records, reviews, task)
    if (review && isHeld(records, reviews, task)) {
      throw heldError(orchestra.id, task)
    }
    if (review) {
      const findings = { must: review.findings, later: review.later ?? [] }
      sent.push({ task, dispatch: await sendBack(orchestra, task, findings) })
    }
  }
  if (sent.length === 0) {
    throw new NotNowError('no findings are waiting to be sent')
  }
  return { sent, next: AFTER_SENT }
}
