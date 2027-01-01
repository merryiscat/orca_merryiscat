import type { Fields } from '../input/read-input.ts'
import { loadJevSettings } from '../judge/jev-settings.ts'
import { judgeSameFinding, type SameJudgement } from '../mediate/scope-judgement.ts'
import type { PlanTask } from '../plan/plan.ts'
import { sharedScopes } from '../plan/scope-overlap.ts'
import { currentDispatch, lastOf, readDecisions, workspacePath } from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { appendReview, readReviews, reviewsOf, VERDICTS } from '../records/reviews.ts'
import { git, headCommit, isClean, rawGit } from '../run/git.ts'
import { describeFailures, runChecks } from '../run/run-checks.ts'
import { recordResult } from '../run/start-task.ts'
import { isMadeReviewer, requireAsked } from './reviewer.ts'
import { sendBack } from './send-findings.ts'
import { BadInputError, NotNowError } from '../errors.ts'

async function changedOutside(task: PlanTask, workspace: string, child: string): Promise<string[]> {
  const base = await git(child, 'merge-base', 'HEAD', await headCommit(workspace))
  // Without -z git writes names that are not ASCII as quoted octal.
  const diff = await rawGit(child, 'diff', '--name-only', '-z', base, 'HEAD')
  const files = diff.split('\0').filter(Boolean)
  return files.filter((file) => sharedScopes(task.scope, [file]).length === 0)
}

/** What a reviewer tells the conductor to do next. */
const REPORTS = {
  pass: 'report pass',
  fix: 'report fix; the conductor runs send-findings',
  user: 'report user, and in one line what the person has to decide',
  again: 'report that the same finding came twice; the conductor starts the task again'
} as const

/** `caller` is the review task that runs this, null for the conductor. */
export async function reviewTask(
  orchestra: Orchestra,
  task: PlanTask,
  input: Fields,
  caller: string | null = null
): Promise<unknown> {
  const asked = input.oneOf('verdict', VERDICTS)
  const findings = input.list('findings')
  const evidence = input.text('evidence')
  if (asked !== 'pass' && findings.length === 0) {
    throw new BadInputError('findings must say what to change or what the person has to decide')
  }
  const records = readDecisions(orchestra.id)
  const started = lastOf(records, task.id, 'started')
  const path = workspacePath(records, task.id)
  if (!started || !currentDispatch(records, task.id) || !path) {
    throw new NotNowError(`${task.id} has not started`)
  }
  const away = path !== orchestra.workspace
  const requireWanted = async (): Promise<void> => {
    if (caller !== null) {
      requireAsked(orchestra, caller, { task: task.id }, away ? await headCommit(path) : null)
    }
  }
  await requireWanted()
  const by = caller ?? input.optional('by') ?? 'fable'
  if (caller === null && isMadeReviewer(records, by)) {
    throw new BadInputError(`by cannot be ${by}: that review task records its own verdict`)
  }
  if (away && asked === 'pass' && !(await isClean(path))) {
    throw new NotNowError(`${task.id} left uncommitted changes in ${path}`)
  }

  const checks = asked === 'pass' ? await runChecks(task.checks ?? [], path) : []
  const outside =
    asked === 'pass' && away && task.repo === undefined
      ? await changedOutside(task, orchestra.workspace, path)
      : []
  const failures = describeFailures(checks)
  // What the commands say outranks what anyone wrote about them.
  const found = [
    ...findings,
    ...(failures ? [`검사가 실패한다.\n${failures}`] : []),
    ...(outside.length > 0 ? [`맡은 범위 밖의 파일이 바뀌었다: ${outside.join(', ')}`] : [])
  ]
  const verdict = asked === 'pass' && found.length > findings.length ? 'fix' : asked

  const before = reviewsOf(readReviews(orchestra.id), 'review').findLast(
    (review) => review.task === task.id && review.at > started.at
  )
  let repeats: SameJudgement | null = null
  if (verdict === 'fix' && before?.verdict === 'fix') {
    repeats = await judgeSameFinding(
      before.findings.join('\n'),
      found.join('\n'),
      loadJevSettings()
    )
  }
  // The checks take long enough for the conductor to have judged it meanwhile.
  await requireWanted()
  appendReview({
    kind: 'review',
    orchestra: orchestra.id,
    task: task.id,
    by,
    verdict,
    findings: found,
    evidence,
    checks,
    commit: await headCommit(path).catch(() => null),
    repeats
  })
  if (verdict === 'pass') {
    recordResult(orchestra, task.id, 'succeeded', null)
  } else if (repeats?.same) {
    recordResult(orchestra, task.id, 'rejected', 'same finding twice')
  }
  if (caller !== null) {
    recordResult(orchestra, caller, 'succeeded', null)
    return { verdict, findings: found, next: REPORTS[repeats?.same ? 'again' : verdict] }
  }
  if (verdict === 'pass') {
    return { verdict, next: away ? 'merge once the others alongside are done' : 'commit' }
  }
  if (verdict === 'user') {
    return { verdict, findings: found, next: 'ask' }
  }
  if (repeats?.same) {
    return { verdict, findings: found, next: 'start again; a stronger model takes over' }
  }
  const sent = await sendBack(orchestra, task.id, found)
  return { verdict, findings: found, sent, next: 'wait for its report, then review again' }
}
