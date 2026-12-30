import type { StructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-host'
import { mintAgentSessionOperationId } from '../../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { sendAgentTurn } from '../../runtime/orchestration/turn-delivery/send-agent-turn'

/** Queued behind a running turn. `orca` hides the message; `person` shows it as theirs. */
export async function tellConductor(
  host: StructuredAgentSessionHost,
  sessionId: string,
  text: string,
  from: 'orca' | 'person'
): Promise<void> {
  const outcome = await sendAgentTurn({
    kind: 'structured-session',
    host,
    sessionId,
    callerKey: `orchestra:${sessionId}`,
    admissionOnly: true,
    turn: {
      body: {
        kind: 'message',
        role: 'user',
        blocks: [{ type: 'text', text }],
        // The only origin the transcript leaves out entirely.
        ...(from === 'orca' ? { origin: 'card-answer' as const } : {})
      },
      ...(from === 'person' ? { personsMessage: true as const } : {}),
      operationId: mintAgentSessionOperationId(Date.now()),
      expectedRuntimeFence: host.deps.store.requireWritableRecord(sessionId).lease.runtimeFence,
      delivery: 'queue'
    }
  })
  if (outcome.kind === 'refused') {
    throw new Error(outcome.refusal.message)
  }
}
