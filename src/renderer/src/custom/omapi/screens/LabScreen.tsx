import React, { useMemo, useRef } from 'react'
import { TableOfContents } from 'lucide-react'
import { OMAPI_CONTENT, type OmapiContent } from '#shared/custom/omapi-screen-content'
import type { LabKind } from '#shared/custom/omapi-screens'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { Button } from '@/components/ui/button'
import { TruncatedSidebarLabel } from '@/components/ui/truncated-sidebar-label'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { RailPageToolbar, RailPageViews } from '@/components/rail-page/RailPageToolbar'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { OmapiBotPane } from '../OmapiBotPane'
import { OmapiEmpty, OmapiReadBody } from '../OmapiReadState'
import { useOmapiBots } from '../omapi-bots'
import { OmapiHeader, OmapiNavGroup, OmapiNavItem, OmapiSideNav } from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { useOmapiContent } from '../use-omapi-content'

type Lab = OmapiContent<'lab'>
type LabDocument = NonNullable<Lab['doc']>

/** Second-level headings, outside code fences. */
function headingsOf(body: string): string[] {
  return body
    .replace(/^```.*?^```/gms, '')
    .split('\n')
    .flatMap((line) => /^##\s+(.+?)\s*$/.exec(line)?.[1]?.replace(/[*`]/g, '') ?? [])
}

function DocumentView({ doc }: { doc: LabDocument }): React.JSX.Element {
  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-(--rail-page-gutter) py-5">
      <h2 className="text-lg font-semibold break-words">{doc.title}</h2>
      {doc.date ? <p className="text-xs text-muted-foreground">{doc.date}</p> : null}
      <CommentMarkdown variant="document" content={doc.body} className="text-sm" />
    </article>
  )
}

function LabOutline({
  headings,
  onShow
}: {
  headings: readonly string[]
  onShow: (index: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  const name = t('custom.omapi.labOutline', 'In this document')
  return (
    <nav
      aria-label={name}
      className="flex max-h-1/2 shrink-0 flex-col border-y border-border bg-muted/50 py-3"
    >
      <h3 className="flex items-center gap-2 px-5 pb-2 text-xs font-medium text-muted-foreground">
        <TableOfContents className="size-3.5 shrink-0" />
        {name}
      </h3>
      <div className="scrollbar-sleek min-h-0 overflow-y-auto pr-2 pl-6.5">
        <div className="flex flex-col border-l border-border pl-1">
          {React.Children.map(headings, (heading, index) => (
            <Button
              variant="ghost-muted-inset"
              size="xs"
              className="w-full justify-start"
              onClick={() => onShow(index)}
            >
              <span className="min-w-0 font-normal">
                <TruncatedSidebarLabel text={heading} />
              </span>
            </Button>
          ))}
        </div>
      </div>
    </nav>
  )
}

export function LabSideList({
  docs,
  current,
  headings,
  onOpen,
  onShowHeading
}: {
  docs: Lab['docs']
  /** The open document's path. */
  current?: string
  /** The open document's headings. */
  headings: readonly string[]
  onOpen: (path: string) => void
  onShowHeading: (index: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  const groups = [
    { group: 'report', name: t('custom.omapi.labReports', 'Reports') },
    { group: 'weekly', name: t('custom.omapi.labWeekly', 'Weekly reports') },
    { group: 'record', name: t('custom.omapi.labRecords', 'Research records') }
  ]
    .map(({ group, name }) => ({ name, docs: docs.filter((doc) => doc.group === group) }))
    .filter((group) => group.docs.length)
  return (
    <OmapiSideNav
      wide
      label={t('custom.omapi.labDocuments', 'Documents')}
      below={headings.length ? <LabOutline headings={headings} onShow={onShowHeading} /> : null}
    >
      {groups.map((group) => (
        <OmapiNavGroup key={group.name} name={group.name}>
          {group.docs.map((doc) => (
            <OmapiNavItem
              key={doc.path}
              current={doc.path === current}
              onClick={() => onOpen(doc.path)}
            >
              {doc.title}
            </OmapiNavItem>
          ))}
        </OmapiNavGroup>
      ))}
    </OmapiSideNav>
  )
}

function LabContent({
  lab,
  onOpen
}: {
  lab: Lab
  onOpen: (path: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const scroller = useRef<HTMLDivElement>(null)
  const body = lab.doc?.body
  const headings = useMemo(() => headingsOf(body ?? ''), [body])
  const showHeading = (index: number): void => {
    scroller.current?.querySelectorAll('h2')[index + 1]?.scrollIntoView({ block: 'start' })
  }
  return (
    <>
      <LabSideList
        docs={lab.docs}
        current={lab.doc?.path}
        headings={headings}
        onOpen={onOpen}
        onShowHeading={showHeading}
      />
      {lab.doc ? (
        <div ref={scroller} className="scrollbar-sleek min-h-0 min-w-0 flex-1 overflow-y-auto">
          <DocumentView key={lab.doc.path} doc={lab.doc} />
        </div>
      ) : (
        <OmapiEmpty>{t('custom.omapi.noDocuments', 'No documents')}</OmapiEmpty>
      )}
    </>
  )
}

export function LabScreen({
  target,
  researcher,
  kind = 'notes',
  item
}: {
  target: RuntimeClientTarget
  researcher?: string
  kind?: LabKind
  item?: string
}): React.JSX.Element {
  const t = useTranslate()
  const read = useOmapiContent(target, OMAPI_CONTENT.lab, {
    screen: 'lab',
    project: researcher,
    kind,
    item
  })
  const { content } = read
  const shown = researcher ?? content?.researcher
  const name = content?.researchers.find((entry) => entry.id === shown)?.name
  const bots = useOmapiBots(target)
  const bot = name ? bots.named(name) : null
  const open = (next: { project?: string; kind?: LabKind; item?: string }): void =>
    appStoreActions.openOmapiPage({ screen: 'lab', ...next })
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <OmapiHeader title={omapiScreenLabel(t, 'lab')} />
      {content ? (
        <RailPageToolbar
          fadeOverflow
          start={
            <RailPageViews
              label={t('custom.omapi.researchers', 'Researchers')}
              items={content.researchers.map((entry) => ({ value: entry.id, label: entry.name }))}
              value={shown ?? null}
              onValueChange={(project) => open({ project, kind })}
            />
          }
          end={
            <RailPageViews
              label={t('custom.omapi.labDocuments', 'Documents')}
              items={[
                { value: 'notes', label: t('custom.omapi.labNotes', 'Notes') },
                { value: 'principles', label: t('custom.omapi.labPrinciples', 'Principles') },
                { value: 'records', label: t('custom.omapi.labRecords', 'Research records') }
              ]}
              value={kind}
              onValueChange={(next) => open({ project: shown, kind: next })}
            />
          }
        />
      ) : null}
      <RailPageBody>
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <OmapiReadBody read={read}>
              {(lab) => (
                <div className="flex min-h-0 flex-1">
                  <LabContent
                    lab={lab}
                    onOpen={(path) => open({ project: shown, kind, item: path })}
                  />
                </div>
              )}
            </OmapiReadBody>
          </div>
          {bot ? <OmapiBotPane key={bot.id} bot={bot} target={target} /> : null}
        </div>
      </RailPageBody>
    </div>
  )
}
