import { appendDecision, readDecisions } from '../records/decisions.ts'
import type { Orchestra } from '../records/orchestras.ts'
import { openConductor } from './open-conductor.ts'
import { isRecord, orca, textField } from './orca-command.ts'

const STOP_ROUNDS = 3

async function unfinishedWorkers(run: string): Promise<string[]> {
  const { workers } = await orca(['orchestration', 'worker-list', '--run', run])
  return (Array.isArray(workers) ? workers : [])
    .filter(isRecord)
    .filter(({ outcome }) => outcome === 'in_progress')
    .map((worker) => textField(worker, 'dispatchId'))
}

/** Marked first: nothing new may start while the running ones are being stopped. */
export async function stopOrchestra(orchestra: Orchestra): Promise<unknown> {
  appendDecision({ kind: 'stopped', orchestra: orchestra.id })
  const tried = new Set<string>()
  let left = await unfinishedWorkers(orchestra.run)
  // Asked again: a start cut off midway leaves a worker that no decision names yet.
  for (let round = 0; round < STOP_ROUNDS && left.length > 0; round += 1) {
    for (const dispatch of left) {
      tried.add(dispatch)
      await orca(['orchestration', 'worker-stop', '--dispatch', dispatch]).catch(() => null)
    }
    left = await unfinishedWorkers(orchestra.run)
  }
  const tasks = new Map(
    readDecisions(orchestra.id).flatMap((record): [string, string][] =>
      record.kind === 'started' || record.kind === 'follow_up'
        ? [[record.dispatch, record.task]]
        : []
    )
  )
  const names = (dispatches: string[]): string[] => [
    ...new Set(dispatches.map((dispatch) => tasks.get(dispatch) ?? dispatch))
  ]
  return { stopped: names([...tried].filter((id) => !left.includes(id))), running: names(left) }
}

export function resumeOrchestra(orchestra: Orchestra): unknown {
  return appendDecision({ kind: 'resumed', orchestra: orchestra.id })
}

/** Workers of this run that no decision covers. Recorded once, so the next look is clean. */
export async function findUnplanned(orchestra: Orchestra): Promise<unknown> {
  const records = readDecisions(orchestra.id)
  const known = new Set(
    records.flatMap((record) =>
      record.kind === 'started' || record.kind === 'follow_up' || record.kind === 'unplanned'
        ? record.dispatch
        : []
    )
  )
  // A start records its worker only once it is up, so an assigned task is already covered.
  const assigned = new Set(
    records.flatMap((record) => (record.kind === 'assign' ? record.orcaTask : []))
  )
  const { workers } = await orca(['orchestration', 'worker-list', '--run', orchestra.run])
  return (Array.isArray(workers) ? workers : []).filter(isRecord).flatMap((worker) => {
    const dispatch = textField(worker, 'dispatchId')
    return known.has(dispatch) || assigned.has(textField(worker, 'taskId'))
      ? []
      : appendDecision({
          kind: 'unplanned',
          orchestra: orchestra.id,
          task: textField(worker, 'taskId'),
          dispatch,
          workspace: typeof worker.workspace === 'string' ? worker.workspace : null
        })
  })
}

/** A chat keeps its model, so a new conductor reads the records and carries on. */
export async function handOver(orchestra: Orchestra, model: 'opus' | 'fable'): Promise<unknown> {
  const request = [
    `오케스트라 ${orchestra.id}를 이어받는다. 앞 지휘자는 멈췄다. 새 계획을 세우지 않는다.`,
    `먼저 \`orca orchestration run-use --id ${orchestra.run}\`로 실행을 넘겨받고, \`orchestra log ${orchestra.id}\`로 계획과 지금까지의 기록을 읽는다.`,
    '`orca orchestration worker-list`로 도는 작업자를 확인하고 남은 일부터 이어 간다. 끝난 작업을 다시 시키지 않는다.'
  ].join('\n')
  const opened = await openConductor(`path:${orchestra.workspace}`, request, model)
  appendDecision({ kind: 'handover', orchestra: orchestra.id, model })
  return opened
}
