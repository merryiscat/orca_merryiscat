import type { OrchestraAnswerResult } from '#shared/custom/custom-rpc-results'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { conductorSession } from './orchestra-chats'
import { openAsks, readAsks, readOrchestras } from './orchestra-records'
import { DispatcherNotNowError, runDispatcher } from './run-dispatcher'
import { tellConductor } from './tell-conductor'

async function answeredBefore(id: string): Promise<OrchestraAnswerResult> {
  const closed = (await readAsks()).findLast(
    (record) => record.kind === 'closed' && record.of === id
  )
  return { delivered: false, answer: closed?.kind === 'closed' ? closed.answer : null }
}

/** The worker gets the answer first; the conductor then reads the same words in its chat. */
export async function answerAsk(
  runtime: OrcaRuntimeService,
  { id, answer }: { id: string; answer: string }
): Promise<OrchestraAnswerResult> {
  const ask = openAsks(await readAsks()).find((record) => record.id === id)
  if (!ask) {
    return answeredBefore(id)
  }
  const orchestra = (await readOrchestras()).find((record) => record.id === ask.orchestra)
  const conductor =
    orchestra && conductorSession(runtime.parts.orchestration.getOrchestrationDb(), orchestra.run)
  if (!conductor) {
    throw new Error('custom_conductor_missing')
  }
  try {
    await runDispatcher(conductor, ['tell', id], answer)
  } catch (error) {
    if (error instanceof DispatcherNotNowError) {
      return answeredBefore(id)
    }
    throw error
  }
  const host = getStructuredAgentSessionHost()
  if (host) {
    // The worker already has it, so a conductor that cannot be told does not undo the answer.
    await tellConductor(host, conductor, `“${ask.question}”\n→ ${answer}`, 'person').catch(
      (error: unknown) => console.warn('[custom] could not tell the conductor', error)
    )
  }
  return { delivered: true, answer }
}
