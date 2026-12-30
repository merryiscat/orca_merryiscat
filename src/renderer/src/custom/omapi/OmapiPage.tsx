import React, { useEffect } from 'react'
import { LayoutDashboard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { RailPage, RailPageBody } from '@/components/rail-page/RailPage'
import { RailPageHeader } from '@/components/rail-page/RailPageHeader'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { OmapiLocation } from '../../../../shared/custom/omapi-screens'
import { useOmapiHost } from '../mount/custom-host-features'
import { omapiScreenLabel } from './omapi-screen-presentation'
import { useOmapiScreen } from './use-omapi-screen'

function OmapiProjectList({ location }: { location: OmapiLocation }): React.JSX.Element {
  const t = useTranslate()
  const onDashboard = location.screen === 'dashboard'
  return (
    <nav
      aria-label={t('custom.omapi.projects', 'Projects')}
      className="flex w-52 shrink-0 flex-col gap-4 border-r border-border p-2 @max-[40rem]/rail-page:hidden"
    >
      <Button
        variant={onDashboard ? 'quiet-fill' : 'ghost'}
        size="sm"
        aria-current={onDashboard ? 'page' : undefined}
        className="justify-start"
        onClick={() => appStoreActions.openOmapiPage({ screen: 'dashboard' })}
      >
        <LayoutDashboard className="size-4" />
        {omapiScreenLabel(t, 'dashboard')}
      </Button>
      <div className="px-2 text-xs font-medium text-muted-foreground">
        {t('custom.omapi.projects', 'Projects')}
      </div>
    </nav>
  )
}

export default function OmapiPage(): React.JSX.Element {
  const t = useTranslate()
  const location = useAppStoreKey('omapiPage')
  const { target, absent } = useOmapiHost()
  const { result, failed, busy, reload } = useOmapiScreen(target, location)
  // The app can restart on this page after its server went back to a build without Omapi.
  useEffect(() => {
    if (absent) {
      appStoreActions.closeOmapiPage()
    }
  }, [absent])
  const title = location.screen === 'room' ? location.project : omapiScreenLabel(t, location.screen)
  const withProjects = location.screen === 'dashboard' || location.screen === 'room'
  return (
    <RailPage>
      <div className="flex min-h-0 flex-1">
        {withProjects ? <OmapiProjectList location={location} /> : null}
        <div className="flex min-w-0 flex-1 flex-col">
          <RailPageHeader
            title={title}
            close={{
              label: t('custom.omapi.close', 'Close'),
              tooltip: t('custom.omapi.close', 'Close'),
              onClose: appStoreActions.closeOmapiPage
            }}
          />
          <RailPageBody>
            {failed ? (
              <div
                role="alert"
                className="flex items-center gap-3 px-(--rail-page-gutter) py-3 text-sm text-destructive"
              >
                {t('custom.omapi.readFailed', "Couldn't read the records.")}
                <Button variant="outline" size="sm" disabled={busy} onClick={reload}>
                  {t('custom.omapi.retry', 'Retry')}
                </Button>
              </div>
            ) : result?.content === null ? (
              <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
                {t('custom.omapi.empty', 'No records')}
              </div>
            ) : null}
          </RailPageBody>
        </div>
      </div>
    </RailPage>
  )
}
