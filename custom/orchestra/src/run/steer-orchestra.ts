import { NotNowError } from '../errors.ts'
import { appendDecision, ofKind, readDecisions } from '../records/decisions.ts'
import { requestOf, type Orchestra } from '../records/orchestras.ts'
import { openConductor } from './open-conductor.ts'
import { isRecord, orca, textField } from './orca-command.ts'
import { heldQuestions, WAITING } from './worker-mail.ts'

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

/** Why the conductor that was asked carries on itself; null when another chat takes over. */
async function keepsConducting(orchestra: Orchestra): Promise<string | null> {
  if (ofKind(readDecisions(orchestra.id), 'handover').length > 0) {
    return `${orchestra.id} was handed over before and is not handed over again`
  }
  const model = requestOf(orchestra)?.model ?? null
  if (model !== null && model !== 'fable') {
    return `the conductor of ${orchestra.id} runs on ${model} and only fable hands over after planning: carry on as its conductor`
  }
  // Orca lets a waiting worker decide alone once its Run has another coordinator.
  const held = await heldQuestions(orchestra.run)
  return held.length > 0
    ? `a worker still waits for an answer (${held.join(', ')}) and would be told to decide alone: hand over once it has been answered`
    : null
}

function takeoverRequest(orchestra: Orchestra, model: string): string {
  const { id, run, request } = orchestra
  const asked = requestOf(orchestra)?.text ?? ''
  return [
    `오케스트라 ${id}를 이어받는다. 계획을 세운 지휘자가 넘겼고, 그 지휘자는 이 오케스트라의 일을 더 하지 않는다. 남은 일을 완료 보고까지 네가 끝낸다. 너는 \`${model}\`로 열렸다.`,
    '완료 기준과 계획은 그대로 따른다. 새 계획을 세우지 않는다(`plan`을 부르지 않는다). 작업을 더하거나 빼야 하면 `add`와 `drop`으로 한다. 다시 넘기지 않는다(`handover`를 부르지 않는다).',
    '스킬의 1절과 2절은 끝났다. 아래를 차례대로 한 다음 3절부터 따른다.',
    `1. \`orca orchestration run-use --id ${run}\`로 실행을 넘겨받는다. 이때부터 작업자의 보고와 질문이 너에게 온다.`,
    `2. \`orchestra log ${id}\`로 계획과 지금까지의 기록을 읽는다.`,
    '3. 넘겨받기 전에 온 글은 앞 지휘자에게 가서 너를 깨우지 않는다. 아래 셋을 찾아 지금 처리한다.',
    `   - 통과했는데 합치지 않은 작업: 기록에 \`result\`가 \`succeeded\`인데 그 뒤의 \`merged\`에 없는 작업이 있으면 \`orchestra merge ${id}\`를 부르고, 이어서 띄울 수 있게 된 작업을 띄운다.`,
    `   - 답을 기다리는 질문: \`orca orchestration inbox --run ${run} --pending-questions\`에 나오는 글마다 스킬 4절대로 한다. 다만 기록에 그 글의 \`open\`이 있고 \`closed\`가 없으면 사용자에게 이미 물은 것이니 다시 판정하지 않는다. 넘겨받을 때 오르카가 그 작업자에게 스스로 정하라고 알렸으므로, \`orca orchestration send --to dispatch:<그 글을 보낸 dispatch> --thread-id <글 번호> --subject '${WAITING.person[0]}' --body '${WAITING.person[1]}'\`로 기다리라고 알리고 그 질문과 추천을 채팅에 다시 적는다.`,
    '   - 지휘자가 정할 것: 마지막 기록이 `conductor_told`인 작업은 그 `why`에 맞는 글이 이미 왔다. 스킬 5절대로 한다.',
    `4. \`orca orchestration worker-list --run ${run}\`로 작업자를 확인한다. 일하고 있는 작업은 기다리고, 끝난 작업을 다시 시키지 않는다. 끝나지 않았는데 쉬고 있고, 위의 질문도 없고 검토를 기다리는 것(마지막 기록이 \`handed_in\`)도 아닌 작업자는 보고 없이 멈춘 것이다. 스킬 4절의 \`judge-stopped\`로 본다. 처리할 것도 띄울 것도 없으면 차례를 끝낸다.`,
    ...(asked
      ? [
          `사용자가 처음 요청한 글(${request})은 아래와 같다. 스킬이 첫 글의 요청이라고 하는 것은 이 글이다.`,
          asked.replaceAll(/^/gm, '> ')
        ]
      : [
          '사용자가 처음 요청한 글은 앞 지휘자의 채팅에 있다. 1의 답에 `previousCoordinator`가 나오면 그 `orca_session_id:` 뒤의 번호로 `orca agent read <번호> --limit 100`을 불러 읽는다. 스킬이 첫 글의 요청이라고 하는 것은 그 글이다. 나오지 않으면 계획의 목적과 완료 기준을 따른다.'
        ])
  ].join('\n')
}

/**
 * A chat keeps its model, so another chat reads the records and carries on.
 * Without a model it is the step after planning, taken once and only by a conductor on fable.
 */
export async function handOver(orchestra: Orchestra, model?: 'opus' | 'fable'): Promise<unknown> {
  const reason = model ? null : await keepsConducting(orchestra)
  if (reason) {
    throw new NotNowError(`${reason}. Nothing was opened.`)
  }
  const to = model ?? 'opus'
  const opened = await openConductor(
    `path:${orchestra.workspace}`,
    takeoverRequest(orchestra, to),
    to
  )
  appendDecision({ kind: 'handover', orchestra: orchestra.id, model: to })
  return {
    ...opened,
    next: 'tell the person in one line that progress and the final report continue in the new chat, then end your turn; you do nothing more for this orchestra, whatever mail still reaches you'
  }
}
