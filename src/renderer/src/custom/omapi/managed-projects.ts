import { toast } from 'sonner'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store'
import { subscribeAppStoreKeys } from '@/store/use-app-store-keys'
import type { OmapiProject } from './omapi-bots'

const listeners = new Set<() => void>()

export function subscribeManagedProjects(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export async function setProjectManaged(
  target: RuntimeClientTarget,
  { path, name }: OmapiProject,
  managed: boolean
): Promise<void> {
  await callRuntimeRpc(target, 'custom.omapi.settings.save', { project: { path, name, managed } })
  listeners.forEach((listener) => listener())
}

const WAIT_MS = 10 * 60_000
let stopWaiting: (() => void) | null = null

/** Adding a project leaves this page for the new workspace, so the wait outlives the page. */
export function manageNextAddedProject(target: RuntimeClientTarget): void {
  stopWaiting?.()
  const hostId = getRuntimeTargetHostId(target)
  const known = new Set(useAppStore.getState().repos.map((repo) => repo.id))
  const unsubscribe = subscribeAppStoreKeys(['repos'], () => {
    const added = useAppStore.getState().repos.find((repo) => !known.has(repo.id))
    if (!added) {
      return
    }
    stopWaiting?.()
    if (getRepoExecutionHostId(added) !== hostId) {
      toast.error(
        translate(
          'custom.omapi.otherHostProject',
          'Omapi manages only the projects on its own server.'
        )
      )
      return
    }
    setProjectManaged(target, { path: added.path, name: added.displayName }, true).catch(() =>
      toast.error(translate('custom.omapi.manageFailed', "Couldn't add the project to Omapi."))
    )
  })
  const timer = setTimeout(() => stopWaiting?.(), WAIT_MS)
  stopWaiting = () => {
    unsubscribe()
    clearTimeout(timer)
    stopWaiting = null
  }
}
