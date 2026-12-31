import React, { useEffect } from 'react'
import { LayoutDashboard, Plus } from 'lucide-react'
import type { Bot } from '#shared/bot-types'
import { OMAPI_CONTENT } from '#shared/custom/omapi-screen-content'
import type { OmapiLocation } from '#shared/custom/omapi-screens'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { AddProjectMenu } from '@/components/sidebar/project-admission/menu/AddProjectMenu'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useListedBotItemsNeedingOwner } from '@/lib/bot-catalog'
import { cn } from '@/lib/class-names'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { appStoreActions } from '@/store/actions'
import { manageNextAddedProject, subscribeManagedProjects } from './managed-projects'
import { useOmapiBots } from './omapi-bots'
import { OmapiNavItem, OmapiNavLabel, OmapiSideNav } from './omapi-layout'
import { omapiScreenLabel } from './omapi-screen-presentation'
import { projectColors } from './project-color'
import { useOmapiContent } from './use-omapi-content'

function WaitingCount({ bot }: { bot: Bot | null }): React.JSX.Element | null {
  const t = useTranslate()
  const waiting = useListedBotItemsNeedingOwner(bot)
  return waiting ? (
    <Badge
      variant="secondary"
      aria-label={t('custom.omapi.waitingCount', '{{total}} to answer', { total: waiting })}
    >
      {waiting}
    </Badge>
  ) : null
}

export function OmapiProjectList({
  location,
  target
}: {
  location: OmapiLocation
  target: RuntimeClientTarget
}): React.JSX.Element {
  const t = useTranslate()
  const bots = useOmapiBots(target)
  const { content, reload } = useOmapiContent(target, OMAPI_CONTENT.projects, {
    screen: 'projects'
  })
  useEffect(() => subscribeManagedProjects(reload), [reload])
  const colors = content ? projectColors(content.projects) : null
  const addLabel = t('custom.omapi.addProject', 'Add project')
  return (
    <OmapiSideNav label={t('custom.omapi.projects', 'Projects')}>
      <OmapiNavItem
        current={location.screen === 'dashboard'}
        onClick={() => appStoreActions.openOmapiPage({ screen: 'dashboard' })}
      >
        <LayoutDashboard className="size-4" />
        {omapiScreenLabel(t, 'dashboard')}
      </OmapiNavItem>
      <OmapiNavLabel>
        {t('custom.omapi.projects', 'Projects')}
        <AddProjectMenu
          side="right"
          align="start"
          tooltipLabel={addLabel}
          defaultHostId={getRuntimeTargetHostId(target)}
          onOpenChange={(open) => {
            if (open) {
              manageNextAddedProject(target)
            }
          }}
          onOpenEntryRequest={(entryRequest) =>
            appStoreActions.openModal('add-repo', { entryRequest })
          }
        >
          <Button variant="ghost" size="icon-xs" aria-label={addLabel}>
            <Plus />
          </Button>
        </AddProjectMenu>
      </OmapiNavLabel>
      {content?.projects.map((project) => (
        <OmapiNavItem
          key={project.path}
          current={location.screen === 'room' && location.project === project.path}
          onClick={() => appStoreActions.openOmapiPage({ screen: 'room', project: project.path })}
        >
          <span
            aria-hidden
            className={cn('size-2 shrink-0 rounded-full', colors?.get(project.path)?.dot)}
          />
          <span className="min-w-0 flex-1 truncate">{project.name}</span>
          <WaitingCount bot={bots.ofProject(project)} />
        </OmapiNavItem>
      ))}
    </OmapiSideNav>
  )
}
