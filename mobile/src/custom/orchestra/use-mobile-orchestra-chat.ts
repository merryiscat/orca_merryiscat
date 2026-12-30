import { useCallback, useEffect, useMemo, useState } from 'react'
import * as z from 'zod'
import {
  OrchestraChatsFrame,
  type OrchestraChat
} from '../../../../src/shared/custom/orchestra-chats'
import { isOrcaSessionId } from '../../../../src/shared/agent-session/identity/orca-session-address'
import type { ConnectionState } from '../../transport/connection/connection-state'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { isMobileMethodUnavailableError } from '../../transport/rpc/mobile-method-unavailable'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

const StreamFailure = z.object({
  error: z.object({ code: z.string() }).optional(),
  message: z.string().optional()
})
const RETRY_MS = 5_000
const ANSWER_TIMEOUT_MS = 60_000

const answerAsk = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'custom.answer-ask',
    method: 'custom.asks.answer',
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'ask-answered',
      z.object({ delivered: z.boolean(), answer: z.string().nullable() })
    )
  })
)

export type MobileOrchestraChat = {
  asks: OrchestraChat['asks']
  reports: OrchestraChat['reports']
  answer: (id: string, text: string) => Promise<{ delivered: boolean; answer: string | null }>
}

/** What the host's records say of the orchestras this chat conducts; null for any other chat. */
export function useMobileOrchestraChat(
  client: RpcClient | null,
  connState: ConnectionState,
  sessionId: string | null
): MobileOrchestraChat | null {
  const [held, setHeld] = useState<{ client: RpcClient; chats: OrchestraChat[] } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const connected = connState === 'connected'
  const structured = sessionId !== null && isOrcaSessionId(sessionId)
  useEffect(() => {
    if (!client || !connected || !structured) {
      return
    }
    let retry: ReturnType<typeof setTimeout> | undefined
    const stop = client.subscribe('custom.orchestra.subscribe', null, (raw) => {
      const frame = OrchestraChatsFrame.safeParse(raw).data
      if (frame?.type === 'chats') {
        setHeld({ client, chats: frame.chats })
        return
      }
      const failure = StreamFailure.safeParse(raw).data
      // A stock Orca refuses the stream; anything else is retried.
      if (
        retry === undefined &&
        !isMobileMethodUnavailableError(failure?.error?.code, failure?.message)
      ) {
        retry = setTimeout(() => setAttempt((count) => count + 1), RETRY_MS)
      }
    })
    return () => {
      clearTimeout(retry)
      stop()
    }
  }, [client, connected, structured, attempt])

  const answer = useCallback<MobileOrchestraChat['answer']>(
    async (id, text) => {
      if (!client) {
        throw new Error('disconnected')
      }
      return answerAsk.interpret(
        await answerAsk.request(client, { id, answer: text }, { timeoutMs: ANSWER_TIMEOUT_MS })
      )
    },
    [client]
  )
  const chat =
    held && held.client === client && sessionId
      ? held.chats.find(({ sessions }) => sessions.includes(sessionId))
      : undefined
  return useMemo(
    () => (chat ? { asks: chat.asks, reports: chat.reports, answer } : null),
    [chat, answer]
  )
}
