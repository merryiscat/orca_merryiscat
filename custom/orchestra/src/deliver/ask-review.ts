import { BadInputError, NotNowError } from '../errors.ts'
import { isWriter, type PlanTask, type ReviewTarget } from '../plan/plan.ts'
import {
  appendDecision,
  currentDispatch,
  isHandedIn,
  isPassed,
  isStopped,
  lastOf,
  ofKind,
  ofTask,
  PROGRESS,
  readDecisions,
  workspacePath,
  type DecisionRecord
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { readReviews, reviewsOf, type ReviewOf } from '../records/reviews.ts'
import { TIERS, type Tier } from '../rules/assignment.ts'
import { git, headCommit, isClean } from '../run/git.ts'
import { startTask } from '../run/start-task.ts'
import { COMMAND } from '../run/worker-brief.ts'
import { sendToWorker, workerOutcome } from '../run/worker-mail.ts'
import { isChecked, passWithOnlyTask, requireFinished, unitWorkspace } from './final-review.ts'
import {
  decidedText,
  finalReviewAgain,
  finalReviewOf,
  reviewerChecks,
  taskReview,
  taskReviewAgain,
  type Place
} from './review-brief.ts'
import { judgeByChecks, reviewByChecks, type Recorded } from './review-task.ts'
import { reviewersOf } from './reviewer.ts'
import { heldError, isHeld, unsentFindings } from './send-findings.ts'
import { MAIN_UNIT, unitTasks } from './unit-tasks.ts'

type Records = readonly DecisionRecord[]

type Verdict = ReviewOf<'review'> | ReviewOf<'final'>
type Ask = {
  target: ReviewTarget
  /** Taken with a number when an earlier task has it. */
  name: string
  title: string
  goal: string
  verify: string
  tier: Tier
  /** What the reviewer is held to. null when the work is not committed. */
  commit: string | null
  /** The whole brief, for one that has not judged this yet; `seen` is what another reviewer found before it. */
  first: (seen: Verdict | null) => string
  /** For the reviewer that judged this before. */
  again: (before: Verdict) => string
  /** Whether an answer on record since then tells the reviewer something new. */
  decided: (since: string) => boolean
  /** The last verdict on this by anyone, for a reviewer that comes to it new. */
  seen: Verdict | null
  note: string | null
  /** The task whose own worker hands it in, null for the conductor. */
  by: string | null
}

function tierOf(records: Records, task: string): Tier {
  return lastOf(records, task, 'assign')?.rule.tier ?? 'normal'
}

function freeName(orchestra: Orchestra, records: Records, name: string): string {
  // A dropped task keeps its name: whatever takes it would count as dropped too.
  const taken = new Set([
    ...orchestra.plan.tasks.map(({ id }) => id),
    ...ofKind(records, 'dropped').map(({ task }) => task)
  ])
  let free = name
  for (let n = 2; taken.has(free); n += 1) {
    free = `${name}-${n}`
  }
  return free
}

/** Work in another repository shares no history with the conductor's; its start tells where it begins. */
async function lastBefore(path: string, at: string | undefined): Promise<string | null> {
  return at
    ? (await git(path, 'rev-list', '-1', '--first-parent', `--before=${at}`, 'HEAD')) || null
    : null
}

async function placeOf(
  orchestra: Orchestra,
  records: Records,
  task: PlanTask,
  path: string
): Promise<Place> {
  const commit = await headCommit(path)
  const base =
    task.repo === undefined
      ? await git(path, 'merge-base', commit, await headCommit(orchestra.workspace))
      : await lastBefore(path, ofKind(records, 'assign').find((one) => one.task === task.id)?.at)
  return { path, base, commit }
}

async function isAtWork(dispatch: string | null): Promise<boolean> {
  const shown = dispatch ? await workerOutcome(dispatch).catch(() => null) : null
  return shown?.outcome === 'in_progress'
}

function verdictsBy(orchestra: string, reviewer: string): Verdict[] {
  const reviews = readReviews(orchestra)
  return [...reviewsOf(reviews, 'review'), ...reviewsOf(reviews, 'final')].filter(
    (one) => one.by === reviewer && !('of' in one)
  )
}

/** Whether the worker now on `task` started this reviewer itself: Orca lets only the starter, or the conductor, write to it again. */
function isHelperOf(records: Records, reviewer: string, task: string): boolean {
  const started = lastOf(records, reviewer, 'started')
  const worker = lastOf(records, task, 'started')
  if (started && worker && started.at < worker.at) {
    return false
  }
  const asked = ofTask(records, reviewer).findLast(
    (one) => one.kind === 'review_asked' && started !== undefined && one.at <= started.at
  )
  return asked?.kind === 'review_asked' && asked.by === task
}

/** One reviewer stays with its work, and is written to every time after, until the work's tier rises. */
async function askReviewer(orchestra: Orchestra, ask: Ask): Promise<string> {
  const records = readDecisions(orchestra.id)
  const isHardEnough = ({ guess }: PlanTask): boolean =>
    TIERS.indexOf(guess) >= TIERS.indexOf(ask.tier)
  const latest = reviewersOf(orchestra.plan, ask.target).findLast(isHardEnough)
  // A worker cannot write to a reviewer the conductor started, so it gets one of its own.
  const known =
    latest && (ask.by === null || isHelperOf(records, latest.id, ask.by)) ? latest : undefined
  const reviewer: PlanTask = {
    id: freeName(orchestra, records, ask.name),
    title: ask.title,
    kind: 'review',
    goal: ask.goal,
    scope: [],
    verify: ask.verify,
    after: [],
    guess: ask.tier,
    reviews: ask.target,
    instructions: '배정기가 띄울 때 볼 커밋과 함께 만든다',
    ...known
  }
  const key = { orchestra: orchestra.id, task: reviewer.id }
  const last = ofTask(records, reviewer.id).findLast(({ kind }) => PROGRESS.includes(kind))
  const isOver = last?.kind === 'result' && last.result === 'succeeded'
  const mail = last?.kind === 'started' || last?.kind === 'follow_up' || isOver
  const dispatch = currentDispatch(records, reviewer.id)
  const before = verdictsBy(orchestra.id, reviewer.id).at(-1)
  if (mail && !isOver && (await isAtWork(dispatch))) {
    throw new NotNowError(
      ask.by === null
        ? `${reviewer.id} is still at it`
        : `${reviewer.id} is still at it; end your turn and call this again when it reports`
    )
  }
  const isSame = ask.commit !== null && before?.commit === ask.commit && ask.note === null
  if (isOver && before && isSame && !ask.decided(before.at)) {
    throw new NotNowError(
      ask.by === null
        ? `nothing changed since ${reviewer.id} said ${before.verdict}; send-findings passes its findings on, and a note tells it what was decided since`
        : `nothing changed since ${reviewer.id} said ${before.verdict}: commit what you changed first, or if a finding is wrong ask the conductor and say why`
    )
  }
  if (!known) {
    appendDecision({ kind: 'tasks_added', orchestra: orchestra.id, tasks: [reviewer] })
  }
  if (ask.by !== null) {
    appendDecision({ kind: 'handed_in', orchestra: orchestra.id, task: ask.by, commit: ask.commit })
  }
  appendDecision({
    kind: 'review_asked',
    ...key,
    commit: ask.commit,
    ...(ask.by !== null && { by: ask.by })
  })
  if (!mail || !dispatch) {
    const { plan } = orchestra
    const tasks = known ? plan.tasks : [...plan.tasks, reviewer]
    await startTask(
      { ...orchestra, plan: { ...plan, tasks } },
      { ...reviewer, guess: ask.tier, instructions: ask.first(known ? null : ask.seen) },
      ask.by !== null
    )
  } else {
    const body = before ? ask.again(before) : ask.first(null)
    const next = await sendToWorker(orchestra.run, dispatch, reviewer.title, body)
    appendDecision({
      kind: 'follow_up',
      ...key,
      dispatch: next,
      before: dispatch,
      why: 'review_again'
    })
  }
  return reviewer.id
}

const AWAIT_REPORT = 'end your turn; its report tells the verdict'

function requireRunning(orchestra: Orchestra): Records {
  const records = readDecisions(orchestra.id)
  if (isStopped(records)) {
    throw new NotNowError(`${orchestra.id} is stopped`)
  }
  return records
}

/** What handing work in came to: a reviewer has it, or its own checks judged it on the spot. */
export type HandedIn =
  | { kind: 'reviewer'; reviewer: string }
  | { kind: 'checks'; recorded: Recorded; away: boolean }

/** `by` is the task when its own worker hands it in: that worker is open and is not told to wait for itself. */
export async function handIn(
  orchestra: Orchestra,
  task: PlanTask,
  note: string | null,
  by: string | null
): Promise<HandedIn> {
  if (!isWriter(task)) {
    throw new BadInputError(`${task.id} changes nothing; read its report and record its result`)
  }
  const records = requireRunning(orchestra)
  const reviews = readReviews(orchestra.id)
  const path = workspacePath(records, task.id)
  const last = ofTask(records, task.id).findLast(({ kind }) => PROGRESS.includes(kind))
  if (!path || last?.kind === 'assign' || last?.kind === 'start_failed') {
    throw new NotNowError(`${task.id} has not started`)
  }
  if (last?.kind === 'result') {
    throw new NotNowError(
      isPassed(records, task.id)
        ? `${task.id} has passed already`
        : `${task.id} ended without work to review; start it again`
    )
  }
  if (by === null && unsentFindings(records, reviews, task.id)) {
    if (isHeld(records, reviews, task.id)) {
      throw heldError(orchestra.id, task.id)
    }
    throw new NotNowError(`send-findings first: ${task.id} was not told what to change`)
  }
  // One that handed its work in stays open until it passes, and only waits.
  const rests = by !== null || isHandedIn(records, task.id)
  if (!rests && (await isAtWork(currentDispatch(records, task.id)))) {
    throw new NotNowError(`${task.id} is still at work`)
  }
  const away = path !== orchestra.workspace
  if (away && !(await isClean(path))) {
    throw new NotNowError(`${task.id} left uncommitted changes in ${path}`)
  }
  const tier = tierOf(records, task.id)
  const mustReview = lastOf(records, task.id, 'assign')?.rule.review === true
  const needsReviewer = mustReview || task.approved || task.reviewVerify
  const isCheckable = tier === 'easy' && task.checks?.length && !needsReviewer
  // A reviewer that has begun on it also sees its findings through.
  if (isCheckable && reviewersOf(orchestra.plan, { task: task.id }).length === 0) {
    if (by !== null) {
      const commit = away ? await headCommit(path) : null
      appendDecision({ kind: 'handed_in', orchestra: orchestra.id, task: task.id, commit })
    }
    return { kind: 'checks', recorded: await judgeByChecks(orchestra, task, note), away }
  }
  const place = away
    ? await placeOf(orchestra, records, task, path)
    : { path, base: null, commit: null }
  // What the worker was last told to change, whoever found it.
  const told = reviewsOf(reviews, 'review').findLast((one) => one.task === task.id) ?? null
  const reviewer = await askReviewer(orchestra, {
    target: { task: task.id },
    name: `${task.id}-review`,
    title: `검토: ${task.title}`,
    goal: `${task.title}의 결과를 완료 기준에 대조해 판정한다`,
    verify: reviewerChecks(task),
    tier,
    commit: place.commit,
    first: (seen) => taskReview(orchestra, task, place, note, seen),
    again: (before) => {
      const earlier = { findings: (told ?? before).findings, commit: before.commit, at: before.at }
      return taskReviewAgain(orchestra, task, place, earlier, note)
    },
    decided: (since) => decidedText(orchestra.id, [task.id], since) !== '',
    seen: told?.verdict === 'fix' ? told : null,
    note,
    by
  })
  return { kind: 'reviewer', reviewer }
}

/** Whether a worker rests because its own reviewer went quiet, and the conductor was told. */
function lostReviewer(records: Records, task: string): boolean {
  return isHandedIn(records, task) && lastOf(records, task, 'conductor_told')?.why === 'reviewer'
}

export async function startReview(
  orchestra: Orchestra,
  task: PlanTask,
  note: string | null
): Promise<unknown> {
  const records = requireRunning(orchestra)
  const dispatch = currentDispatch(records, task.id)
  // A reviewer the worker starts reports to it; one started here would wake the conductor for each fix.
  if (note === null && dispatch && lostReviewer(records, task.id)) {
    const reviewer = reviewersOf(orchestra.plan, { task: task.id }).at(-1)?.id ?? ''
    const last = ofTask(records, reviewer).findLast(({ kind }) => PROGRESS.includes(kind))
    if (last?.kind === 'started' || last?.kind === 'follow_up') {
      throw new NotNowError(
        `record how ${reviewer} ended first: result ${orchestra.id}/${reviewer} failed "<reason>"`
      )
    }
    const again = `검토를 다시 맡긴다. \`${COMMAND} submit ${orchestra.id}/${task.id}\`를 다시 부르고 답의 \`next\`대로 한다.`
    const next = await sendToWorker(orchestra.run, dispatch, '검토를 다시 맡긴다', again)
    if (next !== dispatch) {
      appendDecision({
        kind: 'follow_up',
        orchestra: orchestra.id,
        task: task.id,
        dispatch: next,
        before: dispatch,
        why: 'review_again'
      })
    }
    return { told: task.id, next: 'end your turn; it hands its work in again' }
  }
  const handed = await handIn(orchestra, task, note, null)
  return handed.kind === 'checks'
    ? reviewByChecks(handed.recorded, handed.away)
    : { reviewer: handed.reviewer, next: AWAIT_REPORT }
}

export async function startFinal(
  orchestra: Orchestra,
  unit: string,
  note: string | null
): Promise<unknown> {
  const records = requireRunning(orchestra)
  const path = unitWorkspace(orchestra, unit)
  requireFinished(orchestra, unit)
  const commit = await headCommit(path)
  if (!isChecked(orchestra, unit, commit)) {
    throw new NotNowError(
      unit === MAIN_UNIT
        ? 'merge first: this commit has no passing checks on record'
        : `${unit} changed after its review`
    )
  }
  const passed = await passWithOnlyTask(orchestra, unit, commit, note)
  if (passed) {
    return { verdict: passed.verdict, of: passed.of, next: 'pr' }
  }
  const tasks = unitTasks(orchestra, unit)
  const ids = tasks.map(({ id }) => id)
  const [only] = tasks
  const place =
    unit === MAIN_UNIT || !only
      ? { path, base: await lastBefore(path, orchestra.at), commit }
      : await placeOf(orchestra, records, only, path)
  const reference = unit === MAIN_UNIT ? orchestra.id : `${orchestra.id}/${unit}`
  const reviewer = await askReviewer(orchestra, {
    target: { unit },
    name: unit === MAIN_UNIT ? 'final-review' : `${unit}-final-review`,
    title: '마지막 검토',
    goal: '합친 전체를 완료 기준에 대조해 판정한다',
    verify: '완료 기준마다 충족했는지를 직접 읽고 돌려서 본다',
    // Each task was judged at its own tier; this looks only at how they fit together.
    tier: 'normal',
    commit,
    first: () => finalReviewOf(orchestra, reference, tasks, place, note),
    again: (before) => finalReviewAgain(orchestra, reference, tasks, place, before, note),
    decided: (since) => decidedText(orchestra.id, ids, since) !== '',
    seen: null,
    note,
    by: null
  })
  return { reviewer, next: AWAIT_REPORT }
}
