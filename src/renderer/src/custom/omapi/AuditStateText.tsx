import type React from 'react'
import type { OmapiContent } from '../../../../shared/custom/omapi-screen-content'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'

type AuditBrief = OmapiContent<'room'>['audits'][number]

export function AuditStateText({
  audit: { state, left, high }
}: {
  audit: AuditBrief
}): React.JSX.Element {
  const t = useTranslate()
  const words = {
    running: t('custom.omapi.auditRunning', 'Running'),
    failed: t('custom.omapi.auditFailed', 'Failed'),
    fixed: t('custom.omapi.auditFixed', 'All fixed'),
    clean: t('custom.omapi.auditClean', 'No findings'),
    fixing: t('custom.omapi.auditFixing', 'Fixing {{left}}', { left })
  }
  return (
    <span
      className={cn(
        state === 'fixed' || state === 'clean' ? 'text-status-success' : '',
        state === 'running' && 'text-agent-working-text',
        state === 'failed' && 'text-destructive'
      )}
    >
      {words[state]}
      {state === 'fixing' && high > 0 ? (
        <span className="text-destructive">
          {' · '}
          {t('custom.omapi.auditHigh', 'high {{high}}', { high })}
        </span>
      ) : null}
    </span>
  )
}
