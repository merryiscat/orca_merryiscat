import React, { useState } from 'react'
import { Bot as BotIcon, Settings } from 'lucide-react'
import type { Bot } from '#shared/bot-types'
import { OMAPI_CONTENT, type OmapiContent } from '#shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { useBotNeedsYouItems } from '@/components/bots/hosts/use-bot-needs-you-items'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { Button } from '@/components/ui/button'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { appStoreActions } from '@/store/actions'
import { AuditStateText } from '../AuditStateText'
import { OmapiBotPane, OmapiSidePane } from '../OmapiBotPane'
import { OmapiCalendar } from '../OmapiCalendar'
import { OmapiNewBot } from '../OmapiNewBot'
import { OmapiReadBody } from '../OmapiReadState'
import { projectBotName, useOmapiBots, writeInBotBox } from '../omapi-bots'
import {
  OmapiCard,
  OmapiFold,
  OmapiHeader,
  OmapiLink,
  OmapiScroll,
  OmapiSection,
  OmapiTable
} from '../omapi-layout'
import { openProjectDocument } from '../open-project-document'
import { useOmapiContent } from '../use-omapi-content'

type Room = OmapiContent<'room'>

function stageNames(t: Translate): string[] {
  return [
    t('custom.omapi.stagePlan', 'Planning'),
    t('custom.omapi.stageDesign', 'Design'),
    t('custom.omapi.stageBuild', 'Build'),
    t('custom.omapi.stageTest', 'Test'),
    t('custom.omapi.stageGrow', 'Improve')
  ]
}

function StageStrip({ stage }: { stage: number }): React.JSX.Element {
  const t = useTranslate()
  const names = stageNames(t)
  return (
    <ol
      aria-label={t('custom.omapi.stage', 'Stage')}
      className="flex overflow-hidden rounded-md border border-border text-xs"
    >
      {names.map((name, index) => (
        <li
          key={name}
          aria-current={index === stage ? 'step' : undefined}
          className={cn(
            'border-r border-border px-2.5 py-1 text-muted-foreground last:border-r-0',
            index < stage && 'bg-muted text-foreground',
            index === stage && 'bg-primary font-medium text-primary-foreground'
          )}
        >
          {name}
        </li>
      ))}
    </ol>
  )
}

function Questions({
  bot,
  onWrite
}: {
  bot: Bot
  onWrite: (text: string) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const { read } = useBotNeedsYouItems(bot)
  if (!read?.items.length) {
    return null
  }
  return (
    <OmapiSection title={t('custom.omapi.toAnswer', 'To answer')}>
      <div className="divide-y divide-border rounded-md border border-border">
        {read.items.flatMap((item) => {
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

function Tasks({
  tasks,
  onWrite
}: {
  tasks: Room['tasks']
  onWrite?: (text: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const columns = [
    { name: t('custom.omapi.planned', 'Planned'), cards: tasks.planned },
    { name: t('custom.omapi.doing', 'In progress'), cards: tasks.doing },
    { name: t('custom.omapi.waiting', 'Waiting'), cards: tasks.waiting },
    { name: t('custom.omapi.done', 'Done'), cards: tasks.done }
  ]
  return (
    <OmapiSection title={t('custom.omapi.tasks', 'Tasks')}>
      <div className="grid grid-cols-4 gap-3 @max-[56rem]/rail-page:grid-cols-2">
        {columns.map(({ name, cards }) => (
          <div key={name} className="flex min-w-0 flex-col gap-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">{name}</h3>
            <div className="scrollbar-sleek flex max-h-96 flex-col gap-1.5 overflow-y-auto">
              {cards.map((card) => (
                <OmapiCard
                  key={`${card.id}:${card.name}`}
                  className="rounded-md border border-border bg-card px-3 py-1.5 text-sm break-words"
                  onClick={onWrite ? () => onWrite(`[${card.id} ${card.name}] `) : undefined}
                >
                  {card.id} {card.name}
                </OmapiCard>
              ))}
            </div>
          </div>
        ))}
      </div>
    </OmapiSection>
  )
}

export function RoomDocuments({
  docs,
  onOpen,
  onDraw
}: {
  docs: Room['docs']
  onOpen: (path: string) => void
  onDraw: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const states: Record<Room['docs'][number]['state'], string> = {
    locked: t('custom.omapi.docLocked', 'Confirmed'),
    ready: t('custom.omapi.docReady', 'Written'),
    missing: t('custom.omapi.docMissing', 'None'),
    undrawn: t('custom.omapi.docMissing', 'None'),
    off: t('custom.omapi.docOff', 'Not needed')
  }
  const names = stageNames(t)
  const stages = [...Map.groupBy(docs, (doc) => doc.stage)].sort(([a], [b]) => a - b)
  return (
    <OmapiTable
      columns="grid-cols-[minmax(0,1fr)_7rem_7rem]"
      heads={[
        t('custom.omapi.deliverable', 'Deliverable'),
        t('custom.omapi.state', 'State'),
        t('custom.omapi.changed', 'Changed')
      ]}
      rows={stages.flatMap(([stage, found]) => [
        ...(names[stage]
          ? [
              {
                key: `stage:${stage}`,
                cells: [
                  <h3 key="stage" className="pt-4 text-sm font-semibold">
                    {names[stage]}
                  </h3>
                ]
              }
            ]
          : []),
        ...found.map((doc) => ({
          key: `${stage}:${doc.name}`,
          cells: [
            <div key="name" className={cn(names[stage] && 'pl-4')}>
              {doc.path ? (
                <OmapiLink onClick={() => onOpen(doc.path)}>{doc.name}</OmapiLink>
              ) : (
                doc.name
              )}
            </div>,
            states[doc.state],
            doc.state === 'undrawn' ? (
              <Button variant="outline" size="xs" onClick={onDraw}>
                {t('custom.omapi.draw', 'Draw')}
              </Button>
            ) : (
              doc.date
            )
          ]
        }))
      ])}
    />
  )
}

function Documents({
  room,
  target
}: {
  room: Room
  target: RuntimeClientTarget
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <OmapiFold title={t('custom.omapi.deliverables', 'Deliverables')}>
      <RoomDocuments
        docs={room.docs}
        onOpen={(path) => openProjectDocument(target, room.project.path, path)}
        onDraw={() => appStoreActions.openOmapiPage({ screen: 'architecture' })}
      />
    </OmapiFold>
  )
}

function Audits({ audits }: { audits: Room['audits'] }): React.JSX.Element {
  const t = useTranslate()
  return (
    <OmapiFold title={t('custom.omapi.audit', 'Audit')}>
      <OmapiTable
        columns="grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem]"
        rows={audits.map((audit) => ({
          key: audit.id,
          cells: [
            audit.kindName,
            <AuditStateText key="state" audit={audit} />,
            audit.state === 'running' ? null : (
              <Button
                key="open"
                variant="outline"
                size="xs"
                onClick={() =>
                  appStoreActions.openOmapiPage({ screen: 'audit', item: String(audit.id) })
                }
              >
                {t('custom.omapi.report', 'Report')}
              </Button>
            )
          ]
        }))}
      />
    </OmapiFold>
  )
}

export function RoomScreen({
  target,
  path
}: {
  target: RuntimeClientTarget
  path: string
}): React.JSX.Element {
  const t = useTranslate()
  const [month, setMonth] = useState<string>()
  const [botOpen, setBotOpen] = useState(true)
  const read = useOmapiContent(target, OMAPI_CONTENT.room, {
    screen: 'room',
    project: path,
    item: month
  })
  const bots = useOmapiBots(target)
  const project = read.content?.project ?? { path, name: path.split('/').at(-1) ?? path }
  const bot = bots.ofProject(project)
  const repoId = bots.repoIdOf(project)
  const botLabel = t('custom.omapi.projectBot', 'Project bot')
  const settingsLabel = t('custom.omapi.projectSettings', 'Project settings')
  const write = bot
    ? (text: string): void => {
        setBotOpen(true)
        void writeInBotBox(bot, text)
      }
    : undefined
  const closeBot = (): void => setBotOpen(false)
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col">
        <OmapiHeader
          title={project.name}
          scope={read.content ? <StageStrip stage={read.content.stage} /> : null}
          actions={
            <>
              <Button
                variant={botOpen ? 'quiet-fill' : 'ghost'}
                size="icon-toolbar"
                aria-pressed={botOpen}
                aria-label={botLabel}
                title={botLabel}
                onClick={() => setBotOpen(!botOpen)}
              >
                <BotIcon />
              </Button>
              {repoId ? (
                <Button
                  variant="ghost"
                  size="icon-toolbar"
                  aria-label={settingsLabel}
                  title={settingsLabel}
                  onClick={() => {
                    appStoreActions.openSettingsTarget({ pane: 'repo', repoId })
                    appStoreActions.openSettingsPage()
                  }}
                >
                  <Settings />
                </Button>
              ) : null}
            </>
          }
        />
        <RailPageBody>
          <OmapiReadBody read={read}>
            {(room) => (
              <OmapiScroll>
                {bot && write ? <Questions bot={bot} onWrite={write} /> : null}
                <OmapiCalendar
                  {...room}
                  withProject={false}
                  onMonth={setMonth}
                  onOpen={write ? (event) => write(`[${event.title}] `) : undefined}
                />
                <Tasks tasks={room.tasks} onWrite={write} />
                <section className="flex flex-col">
                  <Documents room={room} target={target} />
                  <Audits audits={room.audits} />
                </section>
              </OmapiScroll>
            )}
          </OmapiReadBody>
        </RailPageBody>
      </div>
      {!botOpen ? null : bot ? (
        <OmapiBotPane bot={bot} target={target} onClose={closeBot} />
      ) : read.content ? (
        <OmapiSidePane label={botLabel} title={botLabel} onClose={closeBot}>
          <OmapiNewBot
            target={target}
            name={projectBotName(project)}
            projectId={bots.projectIdOf(project)}
            back={{ screen: 'room', project: path }}
          />
        </OmapiSidePane>
      ) : null}
    </>
  )
}
