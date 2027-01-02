import { readDecisions } from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { isRecord, orca } from './orca-command.ts'
import { workersOf } from './worker-mail.ts'

async function isInPane(dispatch: string, pane: string): Promise<boolean> {
  const shown = await orca(['orchestration', 'worker-show', '--dispatch', dispatch, '--full'])
  return isRecord(shown.dispatch) && shown.dispatch.assigneePaneKey === pane
}

/** Orca binds a Run to whoever coordinates it, and refuses that to a worker still at work in it. */
async function isCoordinator(run: string): Promise<boolean> {
  const bound = await orca(['orchestration', 'run-current']).catch(() => null)
  return bound?.runId === run
}

/** The task whose worker runs this command, null for the conductor: told by Orca, never by the input. */
export async function callerTask(orchestra: Orchestra): Promise<string | null> {
  const { ORCA_TERMINAL_HANDLE: handle, ORCA_AGENT_PANE, ORCA_PANE_KEY } = process.env
  const pane = ORCA_AGENT_PANE || ORCA_PANE_KEY
  if (!handle && !pane) {
    return null
  }
  const workers = await workersOf(orchestra.run)
  let mine = handle ? workers.find(({ terminal }) => terminal === handle) : undefined
  if (!mine && (await isCoordinator(orchestra.run))) {
    return null
  }
  // A shell can keep a handle Orca has since replaced; its pane stays the same.
  for (const worker of mine || !pane ? [] : workers) {
    if (
      worker.terminalState !== 'released' &&
      (await isInPane(String(worker.dispatchId), pane ?? ''))
    ) {
      mine = worker
      break
    }
  }
  if (!mine) {
    return null
  }
  const { dispatchId, taskId } = mine
  const owner = readDecisions(orchestra.id).find(
    (record) =>
      (record.kind === 'started' || record.kind === 'follow_up') && record.dispatch === dispatchId
  )
  return owner && 'task' in owner ? owner.task : String(taskId)
}
