import type { Fields } from '../input/read-input.ts'
import { loadJevSettings } from '../judge/jev-settings.ts'
import { judgeSameFinding, type SameJudgement } from '../mediate/scope-judgement.ts'
import type { PlanTask } from '../plan/plan.ts'
import { sharedScopes } from '../plan/scope-overlap.ts'
import { scopeOf } from '../records/answers.ts'
import {
  currentDispatch,
  isHandedIn,
  lastOf,
  readDecisions,
  workspacePath
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { appendReview, readReviews, reviewsOf, VERDICTS, type Verdict } from '../records/reviews.ts'
import { git, headCommit, isClean, rawGit } from '../run/git.ts'
import { describeFailures, runChecks } from '../run/run-checks.ts'
import { recordResult } from '../run/start-task.ts'
import { sendToWorker } from '../run/worker-mail.ts'
import { CHECKS, isMadeReviewer, readFindings, requireAsked, type Findings } from './reviewer.ts'
import { AFTER_SENT, heldError, isHeld, sendBack } from './send-findings.ts'
import { BadInputError, NotNowError } from '../errors.ts'

async function changedOutside(
  { id, workspace }: Orchestra,
  task: PlanTask,
  child: string
): Promise<string[]> {
  const scope = scopeOf(id, task)
  const base = await git(child, 'merge-base', 'HEAD', await headCommit(workspace))
  // Without -z git writes names that are not ASCII as quoted octal.
  const diff = await rawGit(child, 'diff', '--name-only', '-z', base, 'HEAD')
  const files = diff.split('\0').filter(Boolean)
  return files.filter((file) => sharedScopes(scope, [file]).length === 0)
}

/** What a reviewer tells the conductor to do next. */
const REPORTS = {
  pass: 'report pass',
  fix: 'report fix; the conductor runs send-findings',
  user: 'report user, and in one line what the person has to decide',
  again: 'report that the same finding came twice; the conductor starts the task again'
} as const

type Given = { verdict: Verdict; findings: Findings; evidence: string; by: string }
export type Recorded = { verdict: Verdict; findings: string[]; isRepeated: boolean }

function workOf(
  orchestra: Orchestra,
  task: string
): { path: string; away: boolean; since: string } {
  const records = readDecisions(orchestra.id)
  const started = lastOf(records, task, 'started')
  const path = workspacePath(records, task)
  if (!started || !currentDispatch(records, task) || !path) {
    throw new NotNowError(`${task} has not started`)
  }
  return { path, away: path !== orchestra.workspace, since: started.at }
}

/** Holds a pass up against the task's checks and scope, then writes the verdict down. */
async function recordVerdict(
  orchestra: Orchestra,
  task: PlanTask,
  given: Given,
  requireWanted: () => Promise<void> = async () => {}
): Promise<Recorded> {
  const { path, away, since } = workOf(orchestra, task.id)
  const asked = given.verdict
  if (away && asked === 'pass' && !(await isClean(path))) {
    throw new NotNowError(`${task.id} left uncommitted changes in ${path}`)
  }
  const checks = asked === 'pass' ? await runChecks(task.checks ?? [], path) : []
  const outside =
    asked === 'pass' && away && task.repo === undefined
      ? await changedOutside(orchestra, task, path)
      : []
  const failures = describeFailures(checks)
  // What the commands say outranks what anyone wrote about them.
  const findings = [
    ...given.findings.must,
    ...(failures ? [`검사가 실패한다.\n${failures}`] : []),
    ...(outside.length > 0 ? [`맡은 범위 밖의 파일이 바뀌었다: ${outside.join(', ')}`] : [])
  ]
  const verdict = asked === 'pass' && findings.length > 0 ? 'fix' : asked

  const before = reviewsOf(readReviews(orchestra.id), 'review').findLast(
    (review) => review.task === task.id && review.at > since
  )
  let repeats: SameJudgement | null = null
  if (verdict === 'fix' && before?.verdict === 'fix') {
    repeats = await judgeSameFinding(
      before.findings.join('\n'),
      findings.join('\n'),
      loadJevSettings()
    )
  }
  // The checks take long enough for the conductor to have judged it meanwhile.
  await requireWanted()
  const isReviewer = isMadeReviewer(readDecisions(orchestra.id), given.by)
  appendReview({
    kind: 'review',
    orchestra: orchestra.id,
    task: task.id,
    // The conductor passed it, so this fix is not its decision.
    by: verdict === asked || isReviewer ? given.by : CHECKS,
    verdict,
    findings,
    later: given.findings.later,
    evidence: given.evidence,
    checks,
    commit: await headCommit(path).catch(() => null),
    repeats
  })
  const isRepeated = repeats?.same === true
  if (verdict === 'pass') {
    recordResult(orchestra, task.id, 'succeeded', null)
  } else if (isRepeated) {
    recordResult(orchestra, task.id, 'rejected', 'same finding twice')
  }
  return { verdict, findings, isRepeated }
}

const START_AGAIN = 'start again; a stronger model takes over'

function afterPass(away: boolean): string {
  return away ? 'merge once the others alongside are done' : 'commit'
}

/** What a worker that handed its work in is told once it passed: only then does it report. */
export function passedNext(task: string): string {
  return `send worker_done once, with the subject "통과: ${task}"`
}

/** A worker that handed its work in rests until told; its own reviewer's report wakes it, nobody else's does. */
async function tellPassed(orchestra: Orchestra, task: string): Promise<string | null> {
  const dispatch = currentDispatch(readDecisions(orchestra.id), task)
  if (!dispatch) {
    return null
  }
  const body = `검토를 통과했다. 이제 worker_done을 한 번 보낸다. 제목은 \`통과: ${task}\`로 한다.`
  // Never a follow_up on record: that would read as sent back after the pass.
  return sendToWorker(orchestra.run, dispatch, '검토 통과', body).then(
    () => null,
    (error: unknown) =>
      `${task} still waits and could not be told it passed: ${error instanceof Error ? error.message.slice(0, 300) : 'unknown'}`
  )
}

/** Easy work that has checks: they decide, and no reviewer is started. */
export async function judgeByChecks(
  orchestra: Orchestra,
  task: PlanTask,
  note: string | null
): Promise<Recorded> {
  const evidence = ['검토자 없이 작업의 검사와 바뀐 범위로 판정했다.', note].filter(Boolean)
  return recordVerdict(orchestra, task, {
    verdict: 'pass',
    findings: { must: [], later: [] },
    evidence: evidence.join('\n'),
    by: CHECKS
  })
}

/** What the conductor reads of a verdict the checks gave. */
export function reviewByChecks(
  { verdict, findings, isRepeated }: Recorded,
  away: boolean
): unknown {
  if (verdict === 'pass') {
    return { verdict, by: CHECKS, next: afterPass(away) }
  }
  return { verdict, by: CHECKS, findings, next: isRepeated ? START_AGAIN : 'send-findings' }
}

/** `caller` is the review task that runs this, null for the conductor. */
export async function reviewTask(
  orchestra: Orchestra,
  task: PlanTask,
  input: Fields,
  caller: string | null = null
): Promise<unknown> {
  const asked = input.oneOf('verdict', VERDICTS)
  const given = readFindings(input, asked)
  const evidence = input.text('evidence')
  const { path, away } = workOf(orchestra, task.id)
  const requireWanted = async (): Promise<void> => {
    if (caller !== null) {
      requireAsked(orchestra, caller, { task: task.id }, away ? await headCommit(path) : null)
    }
  }
  await requireWanted()
  const by = caller ?? input.optional('by') ?? 'fable'
  const before = readDecisions(orchestra.id)
  if (caller === null && isMadeReviewer(before, by)) {
    throw new BadInputError(`by cannot be ${by}: that review task records its own verdict`)
  }
  const { verdict, findings, isRepeated } = await recordVerdict(
    orchestra,
    task,
    { verdict: asked, findings: given, evidence, by },
    requireWanted
  )
  // The worker that asked for this review is woken by its report, and then asks what it came to.
  const isForWorker = caller !== null && lastOf(before, caller, 'review_asked')?.by === task.id
  if (caller !== null && isForWorker) {
    recordResult(orchestra, caller, 'succeeded', null)
    return {
      verdict,
      findings,
      next: `send worker_done in one line: "${verdict}: ${task.id}". Its worker takes it from there`
    }
  }
  const warning =
    verdict === 'pass' && isHandedIn(before, task.id) ? await tellPassed(orchestra, task.id) : null
  const told = warning ? { warning } : {}
  if (caller !== null) {
    recordResult(orchestra, caller, 'succeeded', null)
    return { verdict, findings, ...told, next: REPORTS[isRepeated ? 'again' : verdict] }
  }
  if (verdict === 'pass') {
    return { verdict, ...told, next: afterPass(away) }
  }
  if (verdict === 'user') {
    return { verdict, findings, next: 'ask' }
  }
  if (isRepeated) {
    return { verdict, findings, next: START_AGAIN }
  }
  if (isHeld(readDecisions(orchestra.id), readReviews(orchestra.id), task.id)) {
    throw heldError(orchestra.id, task.id)
  }
  const sent = await sendBack(orchestra, task.id, { must: findings, later: given.later })
  return { verdict, findings, sent, next: AFTER_SENT }
}
