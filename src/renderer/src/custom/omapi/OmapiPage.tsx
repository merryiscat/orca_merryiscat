import React, { useEffect } from 'react'
import type { OmapiLocation } from '../../../../shared/custom/omapi-screens'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { RailPage } from '@/components/rail-page/RailPage'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useOmapiHost } from '../mount/custom-host-features'
import { OmapiProjectList } from './OmapiProjectList'
import { AgentsScreen } from './screens/AgentsScreen'
import { ArchitectureScreen } from './screens/ArchitectureScreen'
import { AuditScreen } from './screens/AuditScreen'
import { BoardScreen } from './screens/BoardScreen'
import { DashboardScreen } from './screens/DashboardScreen'
import { LabScreen } from './screens/LabScreen'
import { PortsScreen } from './screens/PortsScreen'
import { RoomScreen } from './screens/RoomScreen'
import { WeeklyScreen } from './screens/WeeklyScreen'

function OmapiScreenContent({
  location,
  target
}: {
  location: OmapiLocation
  target: RuntimeClientTarget
}): React.JSX.Element {
  if (location.screen === 'room') {
    return <RoomScreen key={location.project} target={target} path={location.project} />
  }
  const { project, item, kind, page } = location
  switch (location.screen) {
    case 'dashboard':
      return <DashboardScreen target={target} />
    case 'weekly':
      return <WeeklyScreen target={target} project={project} day={item} />
    case 'board':
      return <BoardScreen target={target} page={page} item={item} />
    case 'lab':
      return <LabScreen target={target} researcher={project} kind={kind} item={item} />
    case 'audit':
      return <AuditScreen target={target} item={item} />
    case 'architecture':
      return <ArchitectureScreen target={target} item={item} />
    case 'agents':
      return <AgentsScreen target={target} />
    case 'ports':
      return <PortsScreen target={target} />
  }
}

export default function OmapiPage(): React.JSX.Element {
  const location = useAppStoreKey('omapiPage')
  const { target, absent } = useOmapiHost()
  // The app can restart on this page after its server went back to a build without Omapi.
  useEffect(() => {
    if (absent) {
      appStoreActions.closeOmapiPage()
    }
  }, [absent])
  const withProjects = location.screen === 'dashboard' || location.screen === 'room'
  return (
    <RailPage>
      {target ? (
        <div className="flex min-h-0 flex-1">
          {withProjects ? <OmapiProjectList location={location} target={target} /> : null}
          <OmapiScreenContent location={location} target={target} />
        </div>
      ) : null}
    </RailPage>
  )
}
