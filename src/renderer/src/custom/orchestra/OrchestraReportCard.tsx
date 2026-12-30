import { useContext } from 'react'
import { ChevronRight, ExternalLink } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { useTranslate } from '@/i18n/use-translate'
import type { OrchestraReport } from '../../../../shared/custom/orchestra-chats'
import { ConductorChatContext } from './conductor-chat-context'

/** The language of the block `orchestra done` gives the conductor. */
const ORCHESTRA_REPORT_LANGUAGE = 'orchestra-report'

function ReportLine({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="space-y-1">
      <h4 className="text-xs font-medium text-muted-foreground">{label}</h4>
      {children}
    </div>
  )
}

function ReportCard({ report }: { report: OrchestraReport }): React.JSX.Element {
  const t = useTranslate()
  const state = report.left
    ? t('custom.orchestra.report.unfinished', 'Not finished')
    : t('custom.orchestra.state.done', 'Done')
  return (
    <section
      aria-label={state}
      className="my-3 space-y-3 rounded-lg border border-border bg-card px-4 py-3 text-sm"
    >
      <h3 className="font-semibold break-words">
        {state} — {report.goal}
      </h3>
      <p className="break-words whitespace-pre-wrap">{report.summary}</p>
      {report.left ? (
        <ReportLine label={t('custom.orchestra.report.left', 'Left to do')}>
          <p className="break-words whitespace-pre-wrap">{report.left}</p>
        </ReportLine>
      ) : null}
      {report.pullRequests.length > 0 ? (
        <ReportLine label={t('custom.orchestra.report.pullRequests', 'Pull requests')}>
          <ul>
            {report.pullRequests.map(({ label, url }) => (
              <li key={url}>
                <a
                  href={url}
                  className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                  onClick={(event) => openAppHttpLinkFromAnchor(event)}
                >
                  {label}
                  <ExternalLink className="size-3" />
                </a>
              </li>
            ))}
          </ul>
        </ReportLine>
      ) : null}
      {report.decided.length > 0 ? (
        <ReportLine label={t('custom.orchestra.report.decided', 'Decided for you')}>
          <ul className="space-y-1">
            {report.decided.map(({ question, answer }) => (
              <li key={`${question}\n${answer}`} className="break-words">
                <span className="text-muted-foreground">{question}</span> {answer}
              </li>
            ))}
          </ul>
        </ReportLine>
      ) : null}
      {report.checked.length > 0 ? (
        <Collapsible>
          <CollapsibleTrigger variant="chat">
            <ChevronRight className="mt-1 size-3 transition-transform group-data-[state=open]:rotate-90" />
            {t('custom.orchestra.report.checked', 'Checked')}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="list-disc space-y-1 pt-1 pl-5">
              {report.checked.map((line) => (
                <li key={line} className="break-words">
                  {line}
                </li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      ) : null}
    </section>
  )
}

/** The report the conductor's message names, or the block as written where no record matches. */
function OrchestraReportCard({
  code,
  children
}: {
  code: string
  children: React.ReactNode
}): React.JSX.Element {
  const chat = useContext(ConductorChatContext)
  const report = chat?.reports.find(({ id }) => id === code.trim())
  return report ? <ReportCard report={report} /> : <>{children}</>
}

export function withOrchestraReport(
  language: string | undefined,
  code: string,
  block: React.JSX.Element
): React.JSX.Element {
  return language === ORCHESTRA_REPORT_LANGUAGE ? (
    <OrchestraReportCard code={code}>{block}</OrchestraReportCard>
  ) : (
    block
  )
}
