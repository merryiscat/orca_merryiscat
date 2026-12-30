import React, { useState } from 'react'
import { Bot, Settings } from 'lucide-react'
import { OMAPI_CONTENT } from '../../../../../shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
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
import { OmapiHeader, OmapiScroll, OmapiSection } from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { useOmapiContent } from '../use-omapi-content'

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
                variant="ghost"
                size="icon-toolbar"
                aria-pressed={botOpen}
                aria-label={t('custom.omapi.pmBot', 'PM bot')}
                title={t('custom.omapi.pmBot', 'PM bot')}
                className={cn(botOpen && 'bg-accent')}
                onClick={() => setBotOpen(!botOpen)}
              >
                <Bot />
              </Button>
              <Button
                variant="ghost"
                size="icon-toolbar"
                aria-label={t('custom.omapi.settings', 'Omapi settings')}
                title={t('custom.omapi.settings', 'Omapi settings')}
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
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-3">
                    {content.sessions.map((session) => (
                      <Button
                        key={session.path}
                        variant="outline"
                        className="h-auto flex-col items-start justify-start gap-1.5 p-3 text-left whitespace-normal"
                        onClick={() =>
                          appStoreActions.openOmapiPage({ screen: 'room', project: session.path })
                        }
                      >
                        <span className="font-medium">{session.name}</span>
                        <span className="line-clamp-5 text-xs font-normal break-words text-muted-foreground">
                          {session.summary || t('custom.omapi.noSession', 'No sessions')}
                        </span>
                      </Button>
                    ))}
                  </div>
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
