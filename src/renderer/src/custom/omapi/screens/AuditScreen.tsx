import type React from 'react'
import { OMAPI_CONTENT, type OmapiContent } from '../../../../../shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { Button } from '@/components/ui/button'
import { PageBackButton } from '@/components/ui/page-back-button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { appStoreActions } from '@/store/actions'
import { AuditStateText } from '../AuditStateText'
import { OmapiReadBody } from '../OmapiReadState'
import {
  BulletList,
  OmapiFold,
  OmapiHeader,
  OmapiLink,
  OmapiScroll,
  OmapiSection,
  OmapiTable,
  ProjectLink
} from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { useOmapiContent } from '../use-omapi-content'

type Audits = OmapiContent<'audit'>
type AuditReport = NonNullable<Audits['report']>

const openAudit = (id: number): void =>
  appStoreActions.openOmapiPage({ screen: 'audit', item: String(id) })

function AuditList({ list }: { list: NonNullable<Audits['list']> }): React.JSX.Element {
  const t = useTranslate()
  return (
    <OmapiScroll>
      <OmapiTable
        columns="grid-cols-[minmax(6rem,1fr)_repeat(4,minmax(0,1fr))]"
        heads={[t('custom.omapi.project', 'Project'), ...list.kinds.map((kind) => kind.name)]}
        rows={list.rows.map((row) => ({
          key: row.path,
          cells: [
            <ProjectLink key="project" path={row.path}>
              {row.name}
            </ProjectLink>,
            ...list.kinds.map(({ kind }) => {
              const audit = row.cells[kind]
              if (!audit) {
                return null
              }
              const words = <AuditStateText audit={audit} />
              return (
                <span key={kind} className="flex flex-wrap items-baseline gap-x-2">
                  {audit.state === 'running' ? (
                    words
                  ) : (
                    <OmapiLink onClick={() => openAudit(audit.id)}>{words}</OmapiLink>
                  )}
                  <span className="text-xs text-muted-foreground">{audit.date.slice(5)}</span>
                </span>
              )
            })
          ]
        }))}
      />
      <OmapiFold title={t('custom.omapi.auditKinds', 'Audit kinds and skills')}>
        <OmapiTable
          columns="grid-cols-2"
          rows={list.kinds.map(({ kind, name, skill }) => ({ key: kind, cells: [name, skill] }))}
        />
      </OmapiFold>
    </OmapiScroll>
  )
}

function Finding({ finding }: { finding: AuditReport['findings'][number] }): React.JSX.Element {
  const t = useTranslate()
  const severities: Partial<Record<string, string>> = {
    high: t('custom.omapi.severityHigh', 'High'),
    medium: t('custom.omapi.severityMedium', 'Medium'),
    low: t('custom.omapi.severityLow', 'Low')
  }
  const facts = [
    { name: t('custom.omapi.findingEffect', 'Effect'), text: finding.why },
    { name: t('custom.omapi.findingFix', 'Fix'), text: finding.fix },
    { name: t('custom.omapi.findingPlace', 'Place'), text: finding.where }
  ].filter(({ text }) => text)
  return (
    <section className="flex flex-col gap-2 rounded-md border border-border p-4 text-sm">
      <h3 className="font-medium break-words">
        <span
          className={cn(
            finding.severity === 'high' && 'text-destructive',
            finding.severity === 'medium' && 'text-agent-question-text',
            finding.severity === 'low' && 'text-muted-foreground'
          )}
        >
          {severities[finding.severity] ?? finding.severity}
        </span>
        {' · '}
        {finding.title}
        {finding.fixed ? (
          <span className="ml-2 text-xs font-normal text-status-success">
            {t('custom.omapi.findingFixed', 'Fixed')}
          </span>
        ) : null}
      </h3>
      <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1">
        {facts.map(({ name, text }) => (
          <div key={name} className="contents">
            <dt className="text-muted-foreground">{name}</dt>
            <dd className="break-words whitespace-pre-wrap">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function Report({ report }: { report: AuditReport }): React.JSX.Element {
  const t = useTranslate()
  return (
    <OmapiScroll className="mx-auto w-full max-w-3xl gap-4">
      <h2 className="text-lg font-semibold break-words">{report.headline}</h2>
      {report.verdicts.length ? (
        <OmapiFold title={t('custom.omapi.verdicts', 'Requirement verdicts')}>
          <OmapiTable
            columns="grid-cols-[5rem_minmax(0,1fr)_7rem]"
            rows={report.verdicts.map(({ id, name, verdict }) => ({
              key: id,
              cells: [id, name, verdict]
            }))}
          />
        </OmapiFold>
      ) : null}
      {report.findings.map((finding) => (
        <Finding key={`${finding.where}:${finding.title}`} finding={finding} />
      ))}
      {report.unchecked.length ? (
        <OmapiFold title={t('custom.omapi.unchecked', 'Not checked')}>
          <BulletList lines={report.unchecked} />
        </OmapiFold>
      ) : null}
      {report.older.length ? (
        <OmapiSection title={t('custom.omapi.olderAudits', 'Earlier audits')}>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {report.older.map(({ id, date }) => (
              <OmapiLink key={id} onClick={() => openAudit(id)}>
                {date}
              </OmapiLink>
            ))}
          </div>
        </OmapiSection>
      ) : null}
    </OmapiScroll>
  )
}

export function AuditScreen({
  target,
  item
}: {
  target: RuntimeClientTarget
  item?: string
}): React.JSX.Element {
  const t = useTranslate()
  const read = useOmapiContent(target, OMAPI_CONTENT.audit, { screen: 'audit', item })
  const report = item ? read.content?.report : null
  const label = omapiScreenLabel(t, 'audit')
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <OmapiHeader
        title={
          item ? (
            <span className="flex items-center gap-2.5">
              <PageBackButton
                label={t('custom.omapi.backToAudits', 'Back to audits')}
                onBack={() => appStoreActions.openOmapiPage({ screen: 'audit' })}
              />
              <span className="truncate">
                {report ? `${report.name} · ${report.kindName}` : label}
              </span>
            </span>
          ) : (
            label
          )
        }
        meta={
          report ? [report.date, report.trigger, report.phase].filter(Boolean).join(' · ') : null
        }
        actions={
          report ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                appStoreActions.openOmapiPage({ screen: 'room', project: report.project })
              }
            >
              {t('custom.omapi.openRoom', 'Open room')}
            </Button>
          ) : null
        }
      />
      <RailPageBody>
        <OmapiReadBody read={read}>
          {(content) =>
            content.report && item ? (
              <Report key={content.report.id} report={content.report} />
            ) : content.list ? (
              <AuditList list={content.list} />
            ) : null
          }
        </OmapiReadBody>
      </RailPageBody>
    </div>
  )
}
