import { NotNowError, WorkFailedError } from '../errors.ts'
import { ancestors, isIndependent, isWriter, type PlanTask } from '../plan/plan.ts'
import {
  appendDecision,
  isMerged,
  isPassed,
  isStopped,
  lastOf,
  pickedOf,
  readDecisions,
  workspacePath,
  type DecisionRecord
} from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { git, gitSucceeds, headCommit, isClean } from '../run/git.ts'
import { describeFailures, runChecks } from '../run/run-checks.ts'
import { isIn } from '../run/start-task.ts'

type Records = readonly DecisionRecord[]

/** Approved children to merge now, or the ones they wait for when there is none. */
function dueChildren(
  orchestra: Orchestra,
  records: Records
): { due: PlanTask[]; waiting: PlanTask[] } {
  const { plan } = orchestra
  const isReady = ({ after }: PlanTask): boolean =>
    after.every((id) => isIn(orchestra, records, id))
  const children = plan.tasks.filter((task) => {
    if (!isWriter(task) || isIndependent(plan, task) || isMerged(records, task.id)) {
      return false
    }
    if (task.rival) {
      const attempts = plan.tasks.filter(({ rival }) => rival === task.rival).map(({ id }) => id)
      return pickedOf(records, attempts) === task.id
    }
    const assign = lastOf(records, task.id, 'assign')
    return assign ? assign.where === 'new-child' : isReady(task)
  })
  const passed = children.filter(({ id }) => isPassed(records, id))
  const open = children.filter((task) => !passed.includes(task))
  const before = ancestors(plan.tasks)
  const isBehind = (later: PlanTask, earlier: PlanTask): boolean =>
    before.get(later.id)?.has(earlier.id) === true
  // What waits for a child cannot hold it up, nor can work that itself waits for a merge.
  const holds = (one: PlanTask, child: PlanTask): boolean =>
    !isBehind(one, child) && (isReady(one) || !open.some((other) => isBehind(other, child)))
  const due = passed.filter((child) => !open.some((one) => holds(one, child)))
  const waiting = open.filter(
    (one) => passed.length === 0 || passed.some((child) => holds(one, child))
  )
  return { due, waiting: due.length > 0 ? [] : waiting }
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
