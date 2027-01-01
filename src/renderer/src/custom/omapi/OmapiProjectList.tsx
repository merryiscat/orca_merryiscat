import React, { useEffect } from 'react'
import { closestCenter, DndContext } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, LayoutDashboard, Plus } from 'lucide-react'
import type { Bot } from '#shared/bot-types'
import { OMAPI_CONTENT } from '#shared/custom/omapi-screen-content'
import type { OmapiLocation } from '#shared/custom/omapi-screens'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { AddProjectMenu } from '@/components/sidebar/project-admission/menu/AddProjectMenu'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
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
import { PROJECT_DRAG_MODIFIERS, useProjectDragSensors, useProjectOrder } from './project-order'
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

function ProjectRow({
  path,
  current,
  moveBy,
  children
}: {
  path: string
  current: boolean
  moveBy: (path: string, step: number) => void
  children: React.ReactNode
}): React.JSX.Element {
  const reducedMotion = usePrefersReducedMotion()
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: path,
    transition: reducedMotion ? null : undefined
  })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn('group/project relative', isDragging && 'z-10 opacity-80')}
    >
      <OmapiNavItem
        {...listeners}
        current={current}
        className={cn(isDragging && 'cursor-grabbing')}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        onClick={() => appStoreActions.openOmapiPage({ screen: 'room', project: path })}
        onKeyDown={(event) => {
          const step = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
          if (step && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
            event.preventDefault()
            moveBy(path, step)
          }
        }}
      >
        {children}
      </OmapiNavItem>
      <GripVertical
        aria-hidden
        className={cn(
          'pointer-events-none absolute top-1/2 left-0 size-3 -translate-y-1/2 text-muted-foreground transition-opacity duration-150 motion-reduce:transition-none',
          !isDragging &&
            'can-hover:opacity-0 can-hover:group-hover/project:opacity-100 can-hover:group-has-[:focus-visible]/project:opacity-100'
        )}
      />
    </div>
  )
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
  const { content, contentTarget, reload } = useOmapiContent(target, OMAPI_CONTENT.projects, {
    screen: 'projects'
  })
  // Another host's rows would open rooms, and save an order, this host does not have.
  const listed = contentTarget === target ? content?.projects : undefined
  useEffect(() => subscribeManagedProjects(reload), [reload])
  const colors = listed ? projectColors(listed) : null
  const { projects, paths, moveBy, onDragStart, onDragEnd } = useProjectOrder(
    target,
    listed,
    reload
  )
  const sensors = useProjectDragSensors()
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
      <DndContext
        sensors={sensors}
        modifiers={PROJECT_DRAG_MODIFIERS}
        collisionDetection={closestCenter}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      >
        <SortableContext items={paths} strategy={verticalListSortingStrategy}>
          <div className="flex flex-col gap-0.5">
            {projects.map((project) => (
              <ProjectRow
                key={project.path}
                path={project.path}
                current={location.screen === 'room' && location.project === project.path}
                moveBy={moveBy}
              >
                <span
                  aria-hidden
                  className={cn('size-2 shrink-0 rounded-full', colors?.get(project.path)?.dot)}
                />
                <span className="min-w-0 flex-1 truncate">{project.name}</span>
                <WaitingCount bot={bots.ofProject(project)} />
              </ProjectRow>
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </OmapiSideNav>
  )
}
