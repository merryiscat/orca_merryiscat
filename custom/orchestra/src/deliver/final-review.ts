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
import {
  appendReview,
  readReviews,
  reviewsOf,
  VERDICTS,
  type ReviewOf,
  type Verdict
} from '../records/reviews.ts'
import { git, headCommit } from '../run/git.ts'
import { isIn, recordResult } from '../run/start-task.ts'
import { isFixedTooOften, readFindings, requireAsked, reviewersOf } from './reviewer.ts'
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

/** The final verdicts on this unit since any of its work was last started. */
export function finalsNow(orchestra: Orchestra, unit: string): ReviewOf<'final'>[] {
  const records = readDecisions(orchestra.id)
  const starts = unitTasks(orchestra, unit).map(
    ({ id }) => lastOf(records, id, 'started')?.at ?? ''
  )
  return reviewsOf(readReviews(orchestra.id), 'final').filter(
    (one) => one.unit === unit && starts.every((at) => one.at > at)
  )
}

/** Whether the conductor passed this commit itself once it had been sent back too often. */
export function isSettled(orchestra: Orchestra, unit: string, commit: string): boolean {
  const finals = finalsNow(orchestra, unit)
  const end = finals.findLastIndex(({ verdict }) => verdict !== 'pass') + 1
  const before = finals.slice(0, end)
  return (
    before.at(-1)?.commit === commit &&
    isFixedTooOften(before) &&
    finals.slice(end).some((one) => one.by === CONDUCTOR && one.commit === commit)
  )
}

/** The pass of a unit's only task, while it says all there is to say about this commit. */
async function onlyVerdict(
  orchestra: Orchestra,
  unit: string,
  commit: string
): Promise<ReviewOf<'review'> | null> {
  const records = readDecisions(orchestra.id)
  const [only, ...others] = unitTasks(orchestra, unit)
  const passed = reviewsOf(readReviews(orchestra.id), 'review').findLast(
    ({ task }) => task === only?.id
  )
  if (
    !only ||
    others.length > 0 ||
    passed?.verdict !== 'pass' ||
    !passed.commit ||
    // A reviewer that has begun on the whole also sees it through.
    reviewersOf(orchestra.plan, { unit }).length > 0 ||
    ofKind(records, 'conflict').some(({ task }) => task === only.id)
  ) {
    return null
  }
  // Work in the conductor's own folder is committed only after its pass.
  if (workspacePath(records, only.id) === orchestra.workspace) {
    return passed
  }
  const unseen = await git(
    unitWorkspace(orchestra, unit),
    'rev-list',
    '--no-merges',
    commit,
    `^${passed.commit}`
  ).catch(() => 'not in this repository')
  return unseen ? null : passed
}

/** With one task there is nothing to fit together, so its own pass stands for the whole. */
export async function passWithOnlyTask(
  orchestra: Orchestra,
  unit: string,
  commit: string,
  note: string | null
): Promise<ReviewOf<'final'> | null> {
  const passed = await onlyVerdict(orchestra, unit, commit)
  return (
    passed &&
    appendReview({
      kind: 'final',
      orchestra: orchestra.id,
      unit,
      by: passed.by,
      verdict: 'pass',
      findings: [],
      evidence: [`작업이 \`${passed.task}\` 하나라 그 통과 판정을 근거로 한다.`, note]
        .filter(Boolean)
        .join('\n'),
      commit,
      of: passed.id
    })
  )
}

/** What the final reviewer reports: what the conductor needs for its next command, and no more. */
const FINAL_REPORTS: Record<Verdict, (reference: string) => string> = {
  pass: () =>
    'send worker_done with "pass" and, for each criterion, one line on whether it is met and why',
  // Orca lets only the conductor give work to workers that have finished.
  fix: (reference) =>
    `send worker_done in one line: "fix: orchestra send-findings ${reference}". The findings are on record`,
  user: () => 'send worker_done with "user" and, in one line, what the person has to decide'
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
  const { must: findings, later } = readFindings(input, verdict)
  if (caller !== null && verdict === 'fix') {
    findingsByTask(orchestra, unit, [...findings, ...later])
  }
  const final = appendReview({
    kind: 'final',
    orchestra: orchestra.id,
    unit,
    by,
    verdict,
    findings,
    later,
    evidence: input.text('evidence'),
    commit
  })
  if (caller === null) {
    return final
  }
  recordResult(orchestra, caller, 'succeeded', null)
  const reference = unit === MAIN_UNIT ? orchestra.id : `${orchestra.id}/${unit}`
  return { verdict, next: FINAL_REPORTS[verdict](reference) }
}
