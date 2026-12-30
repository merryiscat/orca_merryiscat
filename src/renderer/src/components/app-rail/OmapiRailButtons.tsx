import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  APP_RAIL_ICON_SIZE,
  APP_RAIL_ICON_STROKE_WIDTH,
  AppRailButton,
  RailItem,
  type AppRailItemId
} from '@/components/app-rail/AppRailButton'
import { navigateFromRail } from '@/components/app-rail/app-rail-navigation'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store/index'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { OMAPI_SCREENS, type OmapiScreen } from '#shared/custom/omapi-screens'
import { useOmapiHost } from '@/custom/mount/custom-host-features'
import { OMAPI_SCREEN_ICON, omapiScreenLabel } from '@/custom/omapi/omapi-screen-presentation'

const ITEMS: readonly AppRailItemId[] = OMAPI_SCREENS.map((screen) => `omapi-${screen}` as const)
// Workspaces, "…" and the account button never fold; a tight group keeps all eight in a short window.
const FIXED_RAIL_SLOTS = 3
const ROOMY_SLOTS = 9
const TIGHT_SLOTS = 7

type OmapiRail = {
  shown: boolean
  /** The rail's button order with these placed after its last page button. */
  itemsAfter: (last: AppRailItemId) => AppRailItemId[]
  active: AppRailItemId | null
  slots: number
}

export function useOmapiRail(capacity: number): OmapiRail {
  const { target } = useOmapiHost()
  const active = useAppStoreFields(['activeView', 'omapiPage'], (state): AppRailItemId | null => {
    if (state.activeView !== 'omapi') {
      return null
    }
    const { screen } = state.omapiPage
    return `omapi-${screen === 'room' ? 'dashboard' : screen}`
  })
  if (!target) {
    return { shown: false, itemsAfter: (last) => [last], active: null, slots: 0 }
  }
  return {
    shown: true,
    itemsAfter: (last) => [last, ...ITEMS],
    active,
    slots: capacity >= FIXED_RAIL_SLOTS + ROOMY_SLOTS ? ROOMY_SLOTS : TIGHT_SLOTS
  }
}

function openScreen(screen: OmapiScreen): void {
  navigateFromRail(() => {
    if (useAppStore.getState().activeView === 'settings') {
      useAppStore.getState().closeSettingsPage()
    }
    const { activeView, omapiPage, openOmapiPage } = useAppStore.getState()
    if (activeView !== 'omapi' || omapiPage.screen !== screen) {
      openOmapiPage({ screen })
    }
  })
}

export function OmapiRailButtons({
  rail,
  tabStopItem
}: {
  rail: OmapiRail
  tabStopItem: AppRailItemId
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!rail.shown) {
    return null
  }
  return (
    <div
      className={cn(
        'flex flex-col items-center',
        rail.slots === ROOMY_SLOTS ? 'gap-3.5' : 'gap-0.5'
      )}
    >
      <div className="h-px w-5 bg-worktree-sidebar-border" aria-hidden />
      {OMAPI_SCREENS.map((screen) => {
        const Icon = OMAPI_SCREEN_ICON[screen]
        const itemId = `omapi-${screen}` as const
        const label = omapiScreenLabel(t, screen)
        return (
          <RailItem key={screen} tooltip={label}>
            <AppRailButton
              itemId={itemId}
              icon={
                <Icon
                  size={APP_RAIL_ICON_SIZE}
                  strokeWidth={APP_RAIL_ICON_STROKE_WIDTH}
                  aria-hidden
                />
              }
              label={label}
              active={rail.active === itemId}
              tabStop={tabStopItem === itemId}
              onClick={() => openScreen(screen)}
            />
          </RailItem>
        )
      })}
    </div>
  )
}
