import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { OrchestraAsk } from '../../../../shared/custom/orchestra-chats'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useOrchestraChat } from './orchestra-chats-feed'

const ANSWER_TIMEOUT_MS = 60_000

function AskCard({
  ask,
  target,
  live
}: {
  ask: OrchestraAsk
  target: RuntimeClientTarget
  live: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const [sending, setSending] = useState(false)
  const answer = async (text: string): Promise<void> => {
    setSending(true)
    try {
      const result = await callRuntimeRpc(
        target,
        'custom.asks.answer',
        { id: ask.id, answer: text },
        { timeoutMs: ANSWER_TIMEOUT_MS }
      )
      if (!result.delivered) {
        toast.info(t('custom.orchestra.alreadyAnswered', 'Already answered'), {
          description: result.answer ?? undefined
        })
      }
    } catch (error) {
      setSending(false)
      toast.error(t('custom.orchestra.answerFailed', "Couldn't send the answer"), {
        description: error instanceof Error ? error.message : undefined
      })
    }
  }
  return (
    <section
      aria-label={t('custom.orchestra.state.asks', 'Needs an answer')}
      className="space-y-2 rounded-lg border border-border bg-card px-4 py-3 text-sm shadow-xs"
    >
      <div className="scrollbar-sleek max-h-48 space-y-1 overflow-y-auto">
        <p className="font-medium break-words whitespace-pre-wrap">{ask.question}</p>
        {ask.why ? (
          <p className="break-words whitespace-pre-wrap text-muted-foreground">{ask.why}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {ask.answers.map((text, index) => (
          <Button
            key={text}
            size="sm"
            variant={index === 0 ? 'default' : 'outline'}
            disabled={sending || !live}
            className="h-auto min-h-8 max-w-full text-left whitespace-normal"
            onClick={() => void answer(text)}
          >
            {text}
          </Button>
        ))}
      </div>
    </section>
  )
}

/** The oldest open question of this chat; the next one follows once it is answered. */
export function OrchestraAskCard({
  target,
  sessionId
}: {
  target: RuntimeClientTarget
  sessionId: string
}): React.JSX.Element | null {
  const { chat, live } = useOrchestraChat(target, sessionId)
  const ask = chat?.asks[0]
  return ask ? (
    <div className="mx-auto w-full max-w-(--chat-content-max-width) shrink-0 px-3 pt-2 sm:px-4">
      <AskCard key={ask.id} ask={ask} target={target} live={live} />
    </div>
  ) : null
}
