import { NotNowError, WorkFailedError } from '../errors.ts'
import { isIndependent, isWriter, type PlanTask } from '../plan/plan.ts'
import {
  appendDecision,
  isMerged,
  isPassed,
  isStopped,
  lastOf,
  ofTask,
  pickedOf,
  readDecisions,
  workspacePath,
  type DecisionKind,
  type DecisionRecord
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { git, gitSucceeds, headCommit, isClean } from '../run/git.ts'
import { describeFailures, runChecks } from '../run/run-checks.ts'
import { isIn } from '../run/start-task.ts'

type Records = readonly DecisionRecord[]

const PROGRESS: readonly DecisionKind[] = [
  'assign',
  'started',
  'start_failed',
  'follow_up',
  'result'
]

function isReady(orchestra: Orchestra, records: Records, { after }: PlanTask): boolean {
  return after.every((id) => isIn(orchestra, records, id))
}

/** At work, or not begun though it could be. What failed may need this merge to start again. */
function isComing(orchestra: Orchestra, records: Records, task: PlanTask): boolean {
  const last = ofTask(records, task.id).findLast(({ kind }) => PROGRESS.includes(kind))
  if (last === undefined || (last.kind === 'start_failed' && last.nothingStarted)) {
    return !lastOf(records, task.id, 'result') && isReady(orchestra, records, task)
  }
  return last.kind !== 'result'
}

/** Approved children, merged all together, and those they have to wait for. */
function dueChildren(
  orchestra: Orchestra,
  records: Records
): { due: PlanTask[]; waiting: PlanTask[] } {
  const { plan } = orchestra
  const children = plan.tasks.filter((task) => {
    if (!isWriter(task) || isIndependent(plan, task) || isMerged(records, task.id)) {
      return false
    }
    if (task.rival) {
      const attempts = plan.tasks.filter(({ rival }) => rival === task.rival).map(({ id }) => id)
      return pickedOf(records, attempts) === task.id
    }
    const assign = lastOf(records, task.id, 'assign')
    return assign ? assign.where === 'new-child' : isReady(orchestra, records, task)
  })
  const due = children.filter(({ id }) => isPassed(records, id))
  const open = children.filter((task) => !due.includes(task))
  // With nothing approved there is nothing to merge, whatever became of the rest.
  const waiting =
    due.length === 0 ? open : open.filter((task) => isComing(orchestra, records, task))
  return { due, waiting }
}

export async function mergeChildren(orchestra: Orchestra): Promise<unknown> {
  const { workspace, plan } = orchestra
  const records = readDecisions(orchestra.id)
  if (isStopped(records)) {
    throw new NotNowError(`${orchestra.id} is stopped`)
  }
  const { due, waiting } = dueChildren(orchestra, records)
  if (waiting.length > 0) {
    throw new NotNowError(`not approved yet: ${waiting.map(({ id }) => id).join(', ')}`)
  }
  if (!(await isClean(workspace))) {
    throw new NotNowError('the conductor workspace has uncommitted changes; commit them first')
  }
  for (const { id, title } of due) {
    const path = workspacePath(records, id)
    if (!path) {
      throw new NotNowError(`${id} has no workspace`)
    }
    const commit = await headCommit(path)
    if (await gitSucceeds(workspace, 'merge-base', '--is-ancestor', commit, 'HEAD')) {
      continue
    }
    const merged = await gitSucceeds(
      workspace,
      'merge',
      '--no-ff',
      '-m',
      `Merge ${id}: ${title}`,
      commit
    )
    if (!merged) {
      const files = (await git(workspace, 'diff', '--name-only', '--diff-filter=U'))
        .split('\n')
        .filter(Boolean)
      if (files.length === 0) {
        throw new WorkFailedError(`${id} could not be merged`)
      }
      appendDecision({ kind: 'conflict', orchestra: orchestra.id, task: id, files })
      throw new WorkFailedError(
        `${id} conflicts in: ${files.join(', ')}. Resolve and commit in ${workspace}, then merge again.`
      )
    }
  }
  const checks = await runChecks(plan.checks, workspace)
  if (!(await isClean(workspace))) {
    throw new WorkFailedError('the checks changed files; commit or ignore them, then merge again')
  }
  const failures = describeFailures(checks)
  const record = appendDecision({
    kind: 'merged',
    orchestra: orchestra.id,
    tasks: due.map(({ id }) => id),
    commit: await headCommit(workspace),
    checks,
    ok: failures === ''
  })
  if (failures) {
    throw new WorkFailedError(
      `the merged result fails its checks. Send the cause back with review.\n${failures}`
    )
  }
  return record
}
