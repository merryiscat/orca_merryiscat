import type { OrchestraTask, OrchestraTaskState } from '#shared/custom/orchestra-chats'

const UNFINISHED_ORDER: readonly Exclude<OrchestraTaskState, 'done'>[] = [
  'working',
  'asks',
  'failed',
  'stopped',
  'waiting'
]

/** Tasks carry no time; the host sends the last handed over last, and those not handed over first. */
export function orderOrchestraTasks(tasks: readonly OrchestraTask[]): {
  unfinished: OrchestraTask[]
  done: OrchestraTask[]
} {
  const newestFirst = tasks.toReversed()
  const inState = (state: OrchestraTaskState): OrchestraTask[] =>
    newestFirst.filter((task) => task.state === state)
  return { unfinished: UNFINISHED_ORDER.flatMap(inState), done: inState('done') }
}
