import { BadInputError, NotNowError, RefusedError } from '../errors.ts'
import { isWriter, type PlanTask } from '../plan/plan.ts'
import {
  appendDecision,
  currentDispatch,
  isHandedIn,
  isPassed,
  isStopped,
  lastOf,
  ofTask,
  PROGRESS,
  readDecisions
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { readReviews, reviewsOf } from '../records/reviews.ts'
import { tellConductor, workerOutcome } from '../run/worker-mail.ts'
import { handIn } from './ask-review.ts'
import { decidedText } from './review-brief.ts'
import { CHECKS, reviewersOf } from './reviewer.ts'
import { passedNext } from './review-task.ts'
import { isHeld, unsentFindings } from './send-findings.ts'

const AWAIT_CONDUCTOR = 'end your turn without worker_done; the conductor was told and decides'
const FIX =
  'fix these, run your checks and commit, then call this again. If a finding is wrong, do not fix it: ask the conductor and say why'

type Wake = readonly [subject: string, body: string]

/** The few words the conductor needs to run its next command; whatever else it wants is on record. */
const WAKES = {
  held: (reference: string, findings: readonly string[]): Wake => [
    '정할 차례',
    `fix가 잇달아 세 번 나와 작업자에게 보내지 않았다. 쟁점만 읽고 \`orchestra review ${reference}\`에 pass나 fix를 적거나, \`orchestra result ${reference} failed "<까닭>"\` 뒤 다시 start한다.\n마지막 지적:\n${listed(findings)}`
  ],
  user: (reference: string, findings: readonly string[]): Wake => [
    '사용자가 정할 것',
    `검토의 판정이 user다. \`orchestra ask ${reference}\`로 묻는다.\n${listed(findings)}`
  ],
  repeated: (reference: string): Wake => [
    '같은 지적이 두 번',
    `고친 뒤에도 같은 지적이 나왔다. \`orchestra start ${reference}\`로 다시 띄운다.`
  ]
}

function listed(findings: readonly string[]): string {
  return findings.map((finding) => `- ${finding}`).join('\n')
}

/** Sent from the worker's own turn, so Orca does not also report that worker as stopped without a word. */
async function wakeOnce(
  orchestra: Orchestra,
  task: string,
  why: string,
  since: string,
  [subject, body]: Wake
): Promise<void> {
  const told = ofTask(readDecisions(orchestra.id), task).some(
    (one) => one.kind === 'conductor_told' && one.why === why && one.at > since
  )
  if (!told) {
    await tellConductor(orchestra.run, `${subject}: ${task}`, body)
    appendDecision({ kind: 'conductor_told', orchestra: orchestra.id, task, why })
  }
}

/** On record as told, as if sent: the worker reads the findings in this command's answer. */
function markTold(orchestra: Orchestra, task: string): void {
  const dispatch = currentDispatch(readDecisions(orchestra.id), task)
  if (dispatch) {
    appendDecision({
      kind: 'follow_up',
      orchestra: orchestra.id,
      task,
      dispatch,
      before: dispatch,
      why: 'review'
    })
  }
}

/** A reviewer that keeps reporting without a verdict would go back and forth with the worker, unseen. */
function askedInVain({ id, plan }: Orchestra, task: string): boolean {
  const records = readDecisions(id)
  const reviewer = reviewersOf(plan, { task }).at(-1)?.id ?? ''
  const since = lastOf(records, reviewer, 'result')?.at ?? ''
  const asked = ofTask(records, reviewer).filter(
    ({ kind, at }) => kind === 'review_asked' && at > since
  )
  return asked.length >= 2
}

/** The review did not start, or its reviewer went quiet: Orca tells that to the worker that started it, not to the conductor. */
async function reportStuck(orchestra: Orchestra, task: string): Promise<unknown> {
  const records = readDecisions(orchestra.id)
  const reference = `${orchestra.id}/${task}`
  const reviewer = reviewersOf(orchestra.plan, { task }).at(-1)?.id ?? ''
  const last = ofTask(records, reviewer).findLast(({ kind }) => PROGRESS.includes(kind))
  const dispatch = currentDispatch(records, reviewer)
  if (dispatch && (last?.kind === 'started' || last?.kind === 'follow_up')) {
    // Orca can call a worker stopped just as mail reaches it.
    if ((await workerOutcome(dispatch).catch(() => null))?.working) {
      throw new NotNowError(`${reviewer} is still at it; end your turn until it reports`)
    }
    await wakeOnce(orchestra, task, 'reviewer', last.at, [
      '검토자가 멈춤',
      `\`${reviewer}\`가 판정을 적지 않고 멈췄다. \`orchestra result ${orchestra.id}/${reviewer} failed "<limit 또는 까닭>"\` 뒤 \`orchestra start-review ${reference}\`를 부른다.`
    ])
    return { next: AWAIT_CONDUCTOR }
  }
  if (!isHandedIn(records, task)) {
    appendDecision({ kind: 'handed_in', orchestra: orchestra.id, task, commit: null })
  }
  // Every try to hand it in is noted, so a later one that fails too is told again.
  const handed = lastOf(readDecisions(orchestra.id), task, 'handed_in')
  await wakeOnce(orchestra, task, 'not_started', handed?.at ?? '', [
    '검토를 시작하지 못함',
    `\`orchestra start-review ${reference}\`를 부른다. 안 되면 까닭이 나온다.`
  ])
  return { next: AWAIT_CONDUCTOR }
}

/** The worker's own way to finish: its work goes to review, and it hears here what that came to. */
export async function submitWork(
  orchestra: Orchestra,
  task: PlanTask,
  caller: string | null,
  word: string | null
): Promise<unknown> {
  if (!isWriter(task)) {
    throw new BadInputError(`${task.id} changes nothing; report its result with worker_done`)
  }
  if (caller !== task.id) {
    throw new RefusedError(
      `only the worker of ${task.id} hands it in; the conductor runs start-review`
    )
  }
  if (word !== null && word !== 'stuck') {
    throw new BadInputError('the only word after the task is stuck')
  }
  const records = readDecisions(orchestra.id)
  if (isStopped(records)) {
    throw new NotNowError(`${orchestra.id} is stopped`)
  }
  const reference = `${orchestra.id}/${task.id}`
  const passed = { verdict: 'pass', next: passedNext(task.id) }
  if (isPassed(records, task.id)) {
    return passed
  }
  const last = ofTask(records, task.id).findLast(({ kind }) => PROGRESS.includes(kind))
  if (last?.kind === 'result') {
    if (last.result === 'rejected') {
      await wakeOnce(orchestra, task.id, 'repeated', last.at, WAKES.repeated(reference))
    }
    return { result: last.result, next: 'end your turn; the conductor starts this work again' }
  }
  const reviews = readReviews(orchestra.id)
  const since = lastOf(records, task.id, 'started')?.at ?? ''
  const review = reviewsOf(reviews, 'review').findLast(
    (one) => one.task === task.id && one.at > since
  )
  const unsent = unsentFindings(records, reviews, task.id)
  if (unsent && isHeld(records, reviews, task.id)) {
    await wakeOnce(orchestra, task.id, 'held', unsent.at, WAKES.held(reference, unsent.findings))
    return { verdict: 'fix', next: AWAIT_CONDUCTOR }
  }
  if (unsent) {
    markTold(orchestra, task.id)
    return { verdict: 'fix', findings: unsent.findings, later: unsent.later ?? [], next: FIX }
  }
  // Once the person's answer is on record, the reviewer is asked again and reads it.
  const isOpen =
    review?.verdict === 'user' && decidedText(orchestra.id, [task.id], review.at) === ''
  if (review && isOpen) {
    await wakeOnce(orchestra, task.id, 'user', review.at, WAKES.user(reference, review.findings))
    return { verdict: 'user', next: AWAIT_CONDUCTOR }
  }
  if (word === 'stuck' || askedInVain(orchestra, task.id)) {
    return reportStuck(orchestra, task.id)
  }
  const handed = await handIn(orchestra, task, null, task.id)
  if (handed.kind === 'reviewer') {
    return {
      reviewer: handed.reviewer,
      next: 'end your turn without worker_done; call this again when the reviewer reports'
    }
  }
  const { verdict, findings, isRepeated } = handed.recorded
  if (verdict === 'pass') {
    return passed
  }
  const at = reviewsOf(readReviews(orchestra.id), 'review').findLast(
    (one) => one.task === task.id
  )?.at
  const isNowHeld = isHeld(readDecisions(orchestra.id), readReviews(orchestra.id), task.id)
  if (isRepeated || isNowHeld) {
    const wake = isRepeated ? WAKES.repeated(reference) : WAKES.held(reference, findings)
    await wakeOnce(orchestra, task.id, isRepeated ? 'repeated' : 'held', at ?? '', wake)
    return { verdict, by: CHECKS, findings, next: AWAIT_CONDUCTOR }
  }
  markTold(orchestra, task.id)
  return { verdict, by: CHECKS, findings, next: FIX }
}
