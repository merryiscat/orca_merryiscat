import { NotNowError, WorkFailedError } from '../errors.ts'
import { isIndependent, isWriter, type PlanTask } from '../plan/plan.ts'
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

/** Children whose turn has come: everything before them is in, and they are not. */
function dueChildren(orchestra: Orchestra, records: Records): PlanTask[] {
  const { plan } = orchestra
  return plan.tasks.filter((task) => {
    if (!isWriter(task) || isIndependent(plan, task) || isMerged(records, task.id)) {
      return false
    }
    if (task.rival) {
      const attempts = plan.tasks.filter(({ rival }) => rival === task.rival).map(({ id }) => id)
      return pickedOf(records, attempts) === task.id
    }
    const assign = lastOf(records, task.id, 'assign')
    const ready = task.after.every((id) => isIn(orchestra, records, id))
    return assign ? assign.where === 'new-child' : ready
  })
}

export async function mergeChildren(orchestra: Orchestra): Promise<unknown> {
  const { workspace, plan } = orchestra
  const records = readDecisions(orchestra.id)
  if (isStopped(records)) {
    throw new NotNowError(`${orchestra.id} is stopped`)
  }
  const due = dueChildren(orchestra, records)
  const waiting = due.filter(({ id }) => !isPassed(records, id)).map(({ id }) => id)
  if (waiting.length > 0) {
    throw new NotNowError(`not approved yet: ${waiting.join(', ')}`)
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
