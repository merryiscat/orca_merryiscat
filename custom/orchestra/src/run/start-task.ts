import { assignTask, type AssignDecision } from '../assign-task.ts'
import { NotNowError } from '../errors.ts'
import { loadJevSettings } from '../judge/jev-settings.ts'
import { isWriter, placementOf, type Placement, type PlanTask } from '../plan/plan.ts'
import { scopeOf } from '../records/answers.ts'
import {
  appendDecision,
  currentDispatch,
  isMerged,
  isPassed,
  lastOf,
  pickedOf,
  readDecisions,
  workspacePath,
  type DecisionRecord,
  type TaskResult
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { readReviews, reviewsOf } from '../records/reviews.ts'
import { assignReview, onModel, raiseAssignment } from '../rules/assignment.ts'
import { loadSettings } from '../settings/orchestra-settings.ts'
import { git, gitSucceeds, headCommit, isClean } from './git.ts'
import { HERE, launchWorker } from './launch-worker.ts'
import { isRecord, orca, OrcaError, textField } from './orca-command.ts'
import { workerBrief } from './worker-brief.ts'
import { workerOutcome } from './worker-mail.ts'

type Records = readonly DecisionRecord[]

/** What a plan writes to run a task in the conductor's own workspace. */
export const HERE_NAME = 'here'

/** Whether later work can build on this task: approved, and merged when it ran elsewhere. */
export function isIn(orchestra: Orchestra, records: Records, id: string): boolean {
  const { tasks } = orchestra.plan
  const task = tasks.find((candidate) => candidate.id === id)
  if (!task) {
    return false
  }
  if (task.rival) {
    // The comparison needs every attempt to be over, not every attempt to be good.
    const assign = lastOf(records, id, 'assign')
    return (
      assign !== undefined &&
      lastOf(records, id, 'result')?.of === lastOf(records, id, 'started')?.id
    )
  }
  if (!isPassed(records, id)) {
    return false
  }
  const attempts = tasks.filter(({ rival }) => rival === id).map((attempt) => attempt.id)
  if (attempts.length > 0) {
    const picked = pickedOf(records, attempts)
    return picked !== null && isMerged(records, picked)
  }
  return lastOf(records, id, 'assign')?.where !== 'new-child' || isMerged(records, id)
}

function requireStartable(orchestra: Orchestra, records: Records, task: PlanTask): boolean {
  const assign = lastOf(records, task.id, 'assign')
  const failure = lastOf(records, task.id, 'start_failed')
  const started = lastOf(records, task.id, 'started')
  const result = lastOf(records, task.id, 'result')
  const startFailed = failure !== undefined && failure.of === assign?.id
  const retry =
    started !== undefined &&
    result?.of === started.id &&
    result.result !== 'succeeded' &&
    (started.of === assign?.id || startFailed)
  if (assign && !retry && !startFailed) {
    throw new NotNowError(`${task.id} was already started (${assign.id})`)
  }
  if (startFailed && !failure.nothingStarted) {
    throw new NotNowError(
      `${task.id} may have a worker already; look at ${failure.orcaTask || 'worker-list'} first`
    )
  }
  const waiting = task.after.filter((id) => !isIn(orchestra, records, id))
  if (waiting.length > 0) {
    throw new NotNowError(`${task.id} waits for: ${waiting.join(', ')}`)
  }
  return retry
}

async function baseBranch(workspace: string): Promise<string> {
  if (!(await isClean(workspace))) {
    throw new NotNowError('commit first: a new workspace starts from the last commit')
  }
  return (await git(workspace, 'branch', '--show-current')) || git(workspace, 'rev-parse', 'HEAD')
}

async function placeArgs(
  orchestra: Orchestra,
  task: PlanTask,
  where: string,
  attempt: number
): Promise<string[]> {
  if (where === 'current' || where === HERE_NAME) {
    return ['--worktree', `path:${orchestra.workspace}`]
  }
  if (where !== 'new-child' && where !== 'new-top-level') {
    return ['--worktree', where]
  }
  const name = `${task.id}-${orchestra.id.slice(-4)}-${attempt}`
  const from = task.repo
    ? ['--repo', task.repo]
    : [
        '--repo',
        `path:${orchestra.workspace}`,
        '--base-branch',
        await baseBranch(orchestra.workspace)
      ]
  // Only where Orca shows it: the recorded `where` still decides what merges into the conductor.
  const shown: Placement = task.repo ? 'new-top-level' : 'new-child'
  return ['--worktree', shown, '--name', name, ...from, '--setup', 'run']
}

/** A folder outside git has nothing to branch from, so its work stays in it. */
async function placeFor({ plan, workspace }: Orchestra, task: PlanTask): Promise<Placement> {
  // Attempts at the same work would overwrite each other there.
  const canBranch =
    task.repo !== undefined ||
    task.rival !== undefined ||
    (await gitSucceeds(workspace, 'rev-parse', '--is-inside-work-tree'))
  return canBranch ? placementOf(plan, task) : 'current'
}

/** Two workers in one workspace would overwrite each other. */
async function retirePrevious(records: Records, task: string): Promise<void> {
  const dispatch = currentDispatch(records, task)
  if (!dispatch) {
    return
  }
  await orca(['orchestration', 'worker-stop', '--dispatch', dispatch]).catch(() => null)
  const { live } = await workerOutcome(dispatch).catch(() => ({ live: false }))
  if (live) {
    throw new NotNowError(`the earlier worker of ${task} (${dispatch}) is still running`)
  }
}

async function earlierAttempt(
  orchestra: Orchestra,
  records: Records,
  { id: task, after }: PlanTask,
  where: string
): Promise<string> {
  // Its workspace is as old as the first attempt; what it waits for may be mended since.
  const base =
    where === 'new-child' && after.length > 0 ? await headCommit(orchestra.workspace) : null
  const reason = lastOf(records, task, 'result')?.reason
  const review = reviewsOf(readReviews(orchestra.id), 'review').findLast((r) => r.task === task)
  const findings = review?.verdict === 'fix' ? review.findings.map((item) => `- ${item}`) : []
  return [
    '이 워크스페이스에는 앞 시도가 남긴 변경이 있다. 먼저 읽고, 쓸 것은 이어서 쓴다.',
    base ? `앞 작업이 그 뒤에 고쳐졌을 수 있다. 먼저 \`git merge ${base}\`로 받는다.` : '',
    reason ? `앞 시도가 끝난 까닭: ${reason}` : '',
    ...findings
  ]
    .filter(Boolean)
    .join('\n')
}

/** `asHelper` when a worker starts it: Orca then has it report to that worker, not to the conductor. */
export async function startTask(
  orchestra: Orchestra,
  task: PlanTask,
  asHelper = false
): Promise<DecisionRecord> {
  const records = readDecisions(orchestra.id)
  const retry = requireStartable(orchestra, records, task)
  const { models } = loadSettings()
  const previous = lastOf(records, task.id, 'assign')
  const { goal, scope, verify, notes } = task

  let decision: AssignDecision
  let where: string = task.workspace ?? (await placeFor(orchestra, task))
  let place: string[]
  if (retry && previous) {
    await retirePrevious(records, task.id)
    // A spent limit says nothing about the work, so it changes the model but not the tier.
    const limited = lastOf(records, task.id, 'result')?.reason === 'limit'
    const neverRan = lastOf(records, task.id, 'started')?.of !== previous.id
    const again = limited || neverRan ? previous.rule : raiseAssignment(previous.rule, models)
    // However its reviewer failed, the work it looks at is no harder for it.
    decision = task.reviews
      ? { judge: null, guess: task.guess, rule: assignReview(task.guess, models) }
      : { judge: null, guess: previous.guess, rule: again }
    where = previous.where
    const path = workspacePath(records, task.id)
    place = path ? ['--worktree', `path:${path}`] : await placeArgs(orchestra, task, where, 1)
  } else {
    place = await placeArgs(orchestra, task, where, (previous?.attempt ?? 0) + 1)
    decision = await assignTask(
      {
        kind: task.kind,
        guess: task.guess,
        seniorModel: task.seniorModel,
        followsGuess: task.reviews !== undefined,
        summary: { goal, scope, verify, notes }
      },
      loadJevSettings(),
      undefined,
      models
    )
    if (task.model) {
      decision = { ...decision, rule: onModel(decision.rule, task.model) }
    }
  }

  const sources = isWriter(task)
    ? []
    : task.after.flatMap((id) => {
        const path = workspacePath(records, id)
        return path ? [{ id, path }] : []
      })
  return launchWorker({
    orchestra,
    task: task.id,
    title: task.title,
    summary: goal,
    brief: workerBrief(
      orchestra.plan,
      { ...task, scope: scopeOf(orchestra.id, task) },
      {
        reference: `${orchestra.id}/${task.id}`,
        ownWorkspace: where !== 'current' && where !== HERE_NAME,
        sources,
        // A review leaves nothing behind, and its instructions are written anew.
        earlier:
          retry && !task.reviews ? await earlierAttempt(orchestra, records, task, where) : null
      }
    ),
    decision,
    where,
    placeArgs: place,
    asHelper
  })
}

export function recordResult(
  orchestra: Orchestra,
  task: string,
  result: TaskResult,
  reason: string | null
): DecisionRecord {
  const records = readDecisions(orchestra.id)
  const started = lastOf(records, task, 'started')
  if (!started) {
    throw new NotNowError(`${task} has not started`)
  }
  const earlier = lastOf(records, task, 'result')
  if (earlier?.of === started.id && earlier.result === result && isPassed(records, task)) {
    return earlier
  }
  return appendDecision({
    kind: 'result',
    orchestra: orchestra.id,
    task,
    of: started.id,
    result,
    reason,
    seconds: Math.round((Date.now() - Date.parse(started.at)) / 1000)
  })
}

/** Takes a task that will not be done out of the plan. What waited for it no longer does. */
export function dropTask(orchestra: Orchestra, task: string, reason: string): DecisionRecord {
  const records = readDecisions(orchestra.id)
  const started = lastOf(records, task, 'started')
  const result = lastOf(records, task, 'result')
  if (started && (result?.of !== started.id || result.result === 'succeeded')) {
    throw new NotNowError(`${task} is running or done; record how it ended first`)
  }
  return appendDecision({ kind: 'dropped', orchestra: orchestra.id, task, reason })
}

export async function createRun(objective: string): Promise<string> {
  return textField(
    await orca(['orchestration', 'run-create', ...HERE, '--objective', objective]),
    'runId'
  )
}

export async function currentWorkspace(): Promise<string> {
  const { worktree } = await orca(['worktree', 'current'])
  if (!isRecord(worktree)) {
    throw new OrcaError('not inside an Orca workspace')
  }
  return textField(worktree, 'path')
}
