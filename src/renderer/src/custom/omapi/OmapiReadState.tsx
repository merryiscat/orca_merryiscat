import type React from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { OmapiRead } from './use-omapi-content'

export function OmapiReadFailure({
  message,
  busy = false,
  onRetry
}: {
  message: string
  busy?: boolean
  onRetry: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="alert"
      className="flex shrink-0 items-center gap-3 px-(--rail-page-gutter) py-3 text-sm text-destructive"
    >
      {message}
      <Button variant="outline" size="sm" disabled={busy} onClick={onRetry}>
        {t('custom.omapi.retry', 'Retry')}
      </Button>
    </div>
  )
}

export function OmapiEmpty({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
      {children}
    </div>
  )
}

/** Failure and no-records words above and in place of a screen's content. */
export function OmapiReadBody<T>({
  read,
  children
}: {
  read: OmapiRead<T>
  children: (content: T) => React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      {read.failed ? (
        <OmapiReadFailure
          message={t('custom.omapi.readFailed', "Couldn't read the records.")}
          busy={read.busy}
          onRetry={read.reload}
        />
      ) : null}
      {read.content === null ? (
        <OmapiEmpty>{t('custom.omapi.empty', 'No records')}</OmapiEmpty>
      ) : read.content === undefined ? null : (
        children(read.content)
      )}
    </>
  )
}
