import type React from 'react'
import { OMAPI_CONTENT, type OmapiContent } from '../../../../../shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useBotNeedsYouItems } from '@/components/activity/inbox/use-bot-needs-you-items'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { RailPageToolbar, RailPageViews } from '@/components/rail-page/RailPageToolbar'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { OmapiBotPane } from '../OmapiBotPane'
import { OmapiEmpty, OmapiReadBody } from '../OmapiReadState'
import { useOmapiBots } from '../omapi-bots'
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

function OneProject({
  one,
  target
}: {
  one: NonNullable<Weekly['one']>
  target: RuntimeClientTarget
}): React.JSX.Element {
  const t = useTranslate()
  const bot = useOmapiBots(target).ofProject(one)
  const { read } = useBotNeedsYouItems(bot)
  const open = [
    ...(read?.items ?? []).map((item) => item.question?.gist ?? item.title),
    ...one.open
  ]
  return (
    <>
      <OmapiScroll>
        <OmapiSection
          title={t('custom.omapi.openChecks', 'Still to check')}
          actions={
            <Button
              variant="outline"
              size="sm"
              onClick={() => appStoreActions.openOmapiPage({ screen: 'room', project: one.path })}
            >
              {t('custom.omapi.openRoom', 'Open room')}
            </Button>
          }
        >
          {open.length ? (
            <BulletList lines={open} />
          ) : (
            <p className="text-sm text-muted-foreground">{t('custom.omapi.none', 'None')}</p>
          )}
          {one.closed.length ? (
            <OmapiFold title={t('custom.omapi.closedChecks', 'Closed checks')}>
              <BulletList lines={one.closed} />
            </OmapiFold>
          ) : null}
        </OmapiSection>
        {one.share ? (
          <ShareCard share={one.share} />
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('custom.omapi.noWeekly', 'No weekly report')}
          </p>
        )}
      </OmapiScroll>
      {bot ? <OmapiBotPane bot={bot} target={target} /> : null}
    </>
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
                <OneProject key={content.one.path} one={content.one} target={target} />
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
