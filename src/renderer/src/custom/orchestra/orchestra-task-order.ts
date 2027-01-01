import type { OrchestraTask, OrchestraTaskState } from '#shared/custom/orchestra-chats'

const UNFINISHED_ORDER: readonly Exclude<OrchestraTaskState, 'done'>[] = [
  'working',
  'asks',
  'failed',
  'stopped',
  'waiting'
]

/** Tasks arrive oldest first and carry no time, so a later place in the list means newer. */
export function orderOrchestraTasks(tasks: readonly OrchestraTask[]): {
  unfinished: OrchestraTask[]
  done: OrchestraTask[]
} {
  const newestFirst = tasks.toReversed()
  const inState = (state: OrchestraTaskState): OrchestraTask[] =>
    newestFirst.filter((task) => task.state === state)
  return { unfinished: UNFINISHED_ORDER.flatMap(inState), done: inState('done') }
}
