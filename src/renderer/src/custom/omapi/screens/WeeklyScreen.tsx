import React, { useState } from 'react'
import { ArrowLeft, Bot as BotIcon, MessageSquare } from 'lucide-react'
import { OMAPI_CONTENT, type OmapiContent } from '#shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { useBotNeedsYouItems } from '@/components/bots/hosts/use-bot-needs-you-items'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { RailPageToolbar, RailPageViews } from '@/components/rail-page/RailPageToolbar'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { appStoreActions } from '@/store/actions'
import { OmapiBotPane, OmapiSidePane } from '../OmapiBotPane'
import { OmapiNewBot } from '../OmapiNewBot'
import { OmapiQuestions } from '../OmapiQuestions'
import { OmapiEmpty, OmapiReadBody } from '../OmapiReadState'
import { projectBotName, useOmapiBots, writeInBotBox } from '../omapi-bots'
import {
  BulletList,
  OmapiFold,
  OmapiHeader,
  OmapiNavItem,
  OmapiScroll,
  OmapiSection,
  OmapiSideNav
} from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { useOmapiContent } from '../use-omapi-content'

type Weekly = OmapiContent<'weekly'>
type Share = Weekly['overall'][number]

const SMOOTH = '순조'
const isSmooth = (share: Share): boolean => share.status === SMOOTH || !share.status

function ShareBody({ share }: { share: Share }): React.JSX.Element {
  const t = useTranslate()
  const columns = [
    { name: t('custom.omapi.doneThisWeek', 'Done this week'), lines: share.done },
    { name: t('custom.omapi.nextWeek', 'Next week'), lines: share.next }
  ]
  return (
    <div className="flex flex-col gap-3 text-sm">
      {share.text ? <p className="break-words whitespace-pre-wrap">{share.text}</p> : null}
      {share.done.length || share.next.length ? (
        <div className="grid grid-cols-2 gap-5 @max-[56rem]/rail-page:grid-cols-1">
          {columns.map(({ name, lines }) => (
            <div key={name} className="flex min-w-0 flex-col gap-1.5">
              <h3 className="text-xs font-medium text-muted-foreground">{name}</h3>
              <BulletList lines={lines} />
            </div>
          ))}
        </div>
      ) : null}
      {share.issues.length ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">
            {t('custom.omapi.issues', 'Issues')}
          </h3>
          <BulletList lines={share.issues} />
        </div>
      ) : null}
    </div>
  )
}

function ShareCard({ share }: { share: Share }): React.JSX.Element {
  return (
    <section className="flex flex-col gap-3 rounded-md border border-border p-4">
      <div className="flex items-baseline gap-2">
        <h2 className="text-sm font-semibold">{share.name}</h2>
        <span className="text-xs text-muted-foreground">{share.status}</span>
      </div>
      <ShareBody share={share} />
    </section>
  )
}

export function WeeklyChecks({
  questions,
  open,
  closed,
  onOpenBot,
  onWrite
}: {
  questions: React.ComponentProps<typeof OmapiQuestions>['items']
  open: readonly string[]
  closed: readonly string[]
  onOpenBot: () => void
  /** Left out while the project has no bot to write to. */
  onWrite?: (text: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      {onWrite ? <OmapiQuestions items={questions} onWrite={onWrite} /> : null}
      <OmapiSection
        title={t('custom.omapi.openChecks', 'Still to check')}
        actions={
          <Button
            variant="outline"
            size="sm"
            className="hidden @max-[56rem]/rail-page:inline-flex"
            onClick={onOpenBot}
          >
            <BotIcon />
            {t('custom.omapi.projectBot', 'Project bot')}
          </Button>
        }
      >
        {!open.length ? (
          <p className="text-sm text-muted-foreground">{t('custom.omapi.none', 'None')}</p>
        ) : onWrite ? (
          <div className="flex flex-col gap-1.5">
            {[...new Set(open)].map((line) => (
              <Button
                key={line}
                variant="outline"
                size="choice-row"
                className="min-h-9 has-[>svg]:px-3"
                onClick={() => onWrite(`[${line}] `)}
              >
                <span className="min-w-0 flex-1 break-words">{line}</span>
                <MessageSquare className="text-muted-foreground" />
              </Button>
            ))}
          </div>
        ) : (
          <BulletList lines={open} />
        )}
        {closed.length ? (
          <OmapiFold title={t('custom.omapi.closedChecks', 'Closed checks')}>
            <BulletList lines={closed} />
          </OmapiFold>
        ) : null}
      </OmapiSection>
    </>
  )
}

/** Side by side; where the page is too narrow for both, the bot takes the list's place. */
export function WeeklyPanes({
  list,
  bot,
  botOpen,
  onBack
}: {
  list: React.ReactNode
  /** One `OmapiSidePane`, which hides itself on a narrow page. */
  bot: React.ReactNode
  botOpen: boolean
  onBack: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <div
        className={cn('flex min-h-0 min-w-0 flex-1', botOpen && '@max-[56rem]/rail-page:hidden')}
      >
        <OmapiScroll>{list}</OmapiScroll>
      </div>
      <div
        className={cn(
          'contents',
          botOpen &&
            '@max-[56rem]/rail-page:flex @max-[56rem]/rail-page:min-w-0 @max-[56rem]/rail-page:flex-1 @max-[56rem]/rail-page:flex-col @max-[56rem]/rail-page:[&>aside]:flex @max-[56rem]/rail-page:[&>aside]:min-h-0 @max-[56rem]/rail-page:[&>aside]:w-full @max-[56rem]/rail-page:[&>aside]:flex-1 @max-[56rem]/rail-page:[&>aside]:border-l-0'
        )}
      >
        {botOpen ? (
          <div className="hidden shrink-0 border-b border-border px-2 py-1.5 @max-[56rem]/rail-page:flex">
            <Button variant="ghost" size="toolbar" onClick={onBack}>
              <ArrowLeft />
              {omapiScreenLabel(t, 'weekly')}
            </Button>
          </div>
        ) : null}
        {bot}
      </div>
    </>
  )
}

function OneProject({
  one,
  day,
  target
}: {
  one: NonNullable<Weekly['one']>
  day?: string
  target: RuntimeClientTarget
}): React.JSX.Element {
  const t = useTranslate()
  const bots = useOmapiBots(target)
  const bot = bots.ofProject(one)
  const { read } = useBotNeedsYouItems(bot)
  // Another day's report shows itself again rather than the bot opened from this one.
  const [opened, setOpened] = useState<{ day?: string } | null>(null)
  const openBot = (): void => setOpened({ day })
  const botLabel = t('custom.omapi.projectBot', 'Project bot')
  return (
    <WeeklyPanes
      botOpen={opened !== null && opened.day === day}
      onBack={() => setOpened(null)}
      list={
        <>
          <WeeklyChecks
            questions={read?.items ?? []}
            open={one.open}
            closed={one.closed}
            onOpenBot={openBot}
            onWrite={
              bot
                ? (text) => {
                    openBot()
                    void writeInBotBox(bot, text)
                  }
                : undefined
            }
          />
          {one.share ? (
            <ShareCard share={one.share} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('custom.omapi.noWeekly', 'No weekly report')}
            </p>
          )}
        </>
      }
      bot={
        bot ? (
          <OmapiBotPane bot={bot} target={target} />
        ) : (
          <OmapiSidePane label={botLabel} title={botLabel}>
            <OmapiNewBot
              target={target}
              name={projectBotName(one)}
              projectId={bots.projectIdOf(one)}
              back={{ screen: 'weekly', project: one.path, item: day }}
            />
          </OmapiSidePane>
        )
      }
    />
  )
}

function Overall({ shares }: { shares: readonly Share[] }): React.JSX.Element {
  const t = useTranslate()
  if (!shares.length) {
    return <OmapiEmpty>{t('custom.omapi.noWeekly', 'No weekly report')}</OmapiEmpty>
  }
  return (
    <OmapiScroll className="gap-3">
      {shares
        .filter((share) => !isSmooth(share))
        .map((share) => (
          <ShareCard key={share.name} share={share} />
        ))}
      <div>
        {shares.filter(isSmooth).map((share) => (
          <OmapiFold key={share.name} title={share.name} note={share.status}>
            <ShareBody share={share} />
          </OmapiFold>
        ))}
      </div>
    </OmapiScroll>
  )
}

export function WeeklyScreen({
  target,
  project,
  day
}: {
  target: RuntimeClientTarget
  project?: string
  day?: string
}): React.JSX.Element {
  const t = useTranslate()
  const read = useOmapiContent(target, OMAPI_CONTENT.weekly, {
    screen: 'weekly',
    project,
    item: day
  })
  const open = (next: { project?: string; item?: string }): void =>
    appStoreActions.openOmapiPage({ screen: 'weekly', ...next })
  const days = read.content?.days ?? []
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <OmapiHeader title={omapiScreenLabel(t, 'weekly')} />
      {days.length ? (
        <RailPageToolbar
          fadeOverflow
          start={
            <RailPageViews
              label={t('custom.omapi.reportDays', 'Report days')}
              items={days.map((value) => ({ value, label: value }))}
              value={read.content?.day ?? null}
              onValueChange={(item) => open({ project, item })}
            />
          }
        />
      ) : null}
      <RailPageBody>
        <OmapiReadBody read={read}>
          {(content) => (
            <div className="flex min-h-0 flex-1">
              <OmapiSideNav label={t('custom.omapi.projects', 'Projects')}>
                <OmapiNavItem current={!project} onClick={() => open({ item: day })}>
                  {t('custom.omapi.overall', 'Overall')}
                </OmapiNavItem>
                {content.projects.map(({ path, name }) => (
                  <OmapiNavItem
                    key={path}
                    current={project === path}
                    onClick={() => open({ project: path, item: day })}
                  >
                    {name}
                  </OmapiNavItem>
                ))}
              </OmapiSideNav>
              {content.one ? (
                <OneProject key={content.one.path} one={content.one} day={day} target={target} />
              ) : (
                <Overall shares={content.overall} />
              )}
            </div>
          )}
        </OmapiReadBody>
      </RailPageBody>
    </div>
  )
}
