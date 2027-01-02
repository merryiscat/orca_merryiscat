import React, { useState } from 'react'
import { Bot, Settings } from 'lucide-react'
import { OMAPI_CONTENT, type OmapiContent } from '#shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { appStoreActions } from '@/store/actions'
import { OmapiBotPane, OmapiSidePane } from '../OmapiBotPane'
import { OmapiCalendar } from '../OmapiCalendar'
import { OmapiNewBot } from '../OmapiNewBot'
import { OmapiReadBody } from '../OmapiReadState'
import { PM_BOT, useOmapiBots } from '../omapi-bots'
import { OmapiCard, OmapiHeader, OmapiScroll, OmapiSection } from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { projectColors } from '../project-color'
import { useOmapiContent } from '../use-omapi-content'

export function OmapiSessionList({
  sessions,
  onOpen
}: {
  sessions: OmapiContent<'dashboard'>['sessions']
  onOpen: (project: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  const colors = projectColors(sessions)
  const held = sessions.filter((session) => session.summary)
  return held.length ? (
    <div className="flex flex-col gap-0.5 text-sm">
      {held.map((session) => (
        <OmapiCard
          key={session.path}
          title={session.summary}
          className="flex items-center gap-2 rounded-md px-2 py-1.5"
          onClick={() => onOpen(session.path)}
        >
          <span
            aria-hidden
            className={cn('size-2 shrink-0 rounded-full', colors.get(session.path)?.dot)}
          />
          <span className="w-40 shrink-0 truncate font-medium">{session.name}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{session.summary}</span>
        </OmapiCard>
      ))}
    </div>
  ) : (
    <span className="text-sm text-muted-foreground">
      {t('custom.omapi.noSession', 'No sessions')}
    </span>
  )
}

export function DashboardScreen({ target }: { target: RuntimeClientTarget }): React.JSX.Element {
  const t = useTranslate()
  const [month, setMonth] = useState<string>()
  const [botOpen, setBotOpen] = useState(false)
  const read = useOmapiContent(target, OMAPI_CONTENT.dashboard, {
    screen: 'dashboard',
    item: month
  })
  const pmBot = useOmapiBots(target).named(PM_BOT)
  const closeBot = (): void => setBotOpen(false)
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col">
        <OmapiHeader
          title={omapiScreenLabel(t, 'dashboard')}
          actions={
            <>
              <Button
                variant={botOpen ? 'quiet-fill' : 'ghost'}
                size="icon-toolbar"
                aria-pressed={botOpen}
                aria-label={t('custom.omapi.pmBot', 'PM bot')}
                title={t('custom.omapi.pmBot', 'PM bot')}
                onClick={() => setBotOpen(!botOpen)}
              >
                <Bot />
              </Button>
              <Button
                variant="ghost"
                size="icon-toolbar"
                aria-label={t('custom.omapi.settings', 'omp settings')}
                title={t('custom.omapi.settings', 'omp settings')}
                onClick={() => {
                  appStoreActions.openSettingsTarget({ pane: 'omapi', repoId: null })
                  appStoreActions.openSettingsPage()
                }}
              >
                <Settings />
              </Button>
            </>
          }
        />
        <RailPageBody>
          <OmapiReadBody read={read}>
            {(content) => (
              <OmapiScroll>
                <OmapiCalendar
                  {...content}
                  withProject
                  colors={projectColors(content.sessions)}
                  onMonth={setMonth}
                  onOpen={(event) =>
                    appStoreActions.openOmapiPage(
                      event.kind === 'weekly'
                        ? { screen: 'weekly', item: event.date }
                        : { screen: 'room', project: event.project }
                    )
                  }
                />
                <OmapiSection title={t('custom.omapi.lastSessions', 'Last sessions')}>
                  <OmapiSessionList
                    sessions={content.sessions}
                    onOpen={(project) => appStoreActions.openOmapiPage({ screen: 'room', project })}
                  />
                </OmapiSection>
              </OmapiScroll>
            )}
          </OmapiReadBody>
        </RailPageBody>
      </div>
      {!botOpen ? null : pmBot ? (
        <OmapiBotPane bot={pmBot} target={target} onClose={closeBot} />
      ) : (
        <OmapiSidePane
          label={t('custom.omapi.pmBot', 'PM bot')}
          title={t('custom.omapi.pmBot', 'PM bot')}
          onClose={closeBot}
        >
          <OmapiNewBot target={target} name={PM_BOT} back={{ screen: 'dashboard' }} />
        </OmapiSidePane>
      )}
    </>
  )
}
