import type { OmapiLocation } from '../../../../shared/custom/omapi-screens'
import type { TopLevelView } from '../../../../shared/ui-chrome/ui-chrome-types'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { isLiveEntry } from '@/store/slices/ui/workspace-navigation-history'
import type { AppState, AppStoreGet, AppStoreSet } from '@/store/types'

export type OmapiViewState = {
  omapiPage: OmapiLocation
  previousViewBeforeOmapi: Exclude<TopLevelView, 'omapi'>
  openOmapiPage: (location: OmapiLocation) => void
  closeOmapiPage: () => void
}

/** One quick-menu screen or project room, so Back steps through them. */
export type OmapiHistoryEntry = { kind: 'omapi-page'; location: OmapiLocation }

function historyIndexBeforeOmapi(state: AppState): number {
  const isOmapi = (index: number): boolean => {
    const entry = state.worktreeNavHistory[index]
    return typeof entry === 'object' && entry.kind === 'omapi-page'
  }
  if (!isOmapi(state.worktreeNavHistoryIndex)) {
    return state.worktreeNavHistoryIndex
  }
  for (let index = state.worktreeNavHistoryIndex - 1; index >= 0; index--) {
    if (!isOmapi(index) && isLiveEntry(state.worktreeNavHistory[index], state)) {
      return index
    }
  }
  return state.worktreeNavHistoryIndex
}

export function createOmapiViewState(set: AppStoreSet, get: AppStoreGet): OmapiViewState {
  return {
    omapiPage: { screen: 'dashboard' },
    previousViewBeforeOmapi: 'terminal',
    openOmapiPage: (location) => {
      if (!isMainWindow()) {
        return
      }
      get().recordViewVisit({ kind: 'omapi-page', location })
      set((state) => ({
        activeView: 'omapi',
        omapiPage: location,
        previousViewBeforeOmapi:
          state.activeView === 'omapi' ? state.previousViewBeforeOmapi : state.activeView
      }))
    },
    closeOmapiPage: () =>
      set((state) => ({
        activeView: state.previousViewBeforeOmapi,
        worktreeNavHistoryIndex: historyIndexBeforeOmapi(state)
      }))
  }
}
