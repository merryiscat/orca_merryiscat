import type React from 'react'
import type { BotItem } from '#shared/bots/items/bot-items'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { OmapiSection } from './omapi-layout'

export function OmapiQuestions({
  items,
  onWrite
}: {
  items: readonly Pick<BotItem, 'uid' | 'title' | 'question'>[]
  onWrite: (text: string) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!items.length) {
    return null
  }
  return (
    <OmapiSection title={t('custom.omapi.toAnswer', 'To answer')}>
      <div className="divide-y divide-border rounded-md border border-border">
        {items.flatMap((item) => {
          const { question, title, uid } = item
          const asks = question?.decisions?.length
            ? question.decisions
            : [{ question: question?.gist ?? question?.text ?? title, replies: [] }]
          return asks.map((ask) => (
            <div
              key={`${uid}:${ask.question}`}
              className="flex flex-wrap items-center gap-3 px-3 py-2.5"
            >
              <div className="min-w-60 flex-1">
                <div className="text-sm font-medium break-words">{ask.question}</div>
                {ask.question === title ? null : (
                  <div className="text-xs text-muted-foreground">{title}</div>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ask.replies.map((reply) => (
                  <Button
                    key={reply.label}
                    size="sm"
                    variant={reply.recommended ? 'default' : 'outline'}
                    onClick={() => onWrite(`> ${ask.question}\n\n${reply.label}`)}
                  >
                    {reply.label}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onWrite(`> ${ask.question}\n\n`)}
                >
                  {ask.replies.length
                    ? t('custom.omapi.otherAnswer', 'Other answer')
                    : t('custom.omapi.answer', 'Answer')}
                </Button>
              </div>
            </div>
          ))
        })}
      </div>
    </OmapiSection>
  )
}
