import { Network } from 'lucide-react'
import { toast } from 'sonner'
import type { TabBarCreateRowItem } from '@/components/tab-bar/create-menu/tab-bar-create-row-item'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { openExistingStructuredSession } from '@/lib/agent-session/open/open-existing-structured-session'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useWorktreeRuntimeTarget } from '@/runtime/rpc/targets/use-worktree-runtime-target'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useCustomFeature } from '../mount/custom-host-features'

const OPEN_TIMEOUT_MS = 60_000

async function openOrchestra(
  target: RuntimeClientTarget,
  worktreeId: string,
  groupId: string
): Promise<void> {
  try {
    const { sessionId } = await callRuntimeRpc(
      target,
      'custom.orchestra.open',
      {
        worktree: `id:${worktreeId}`,
        groupId,
        title: translate('custom.orchestra.tab', 'Orchestra')
      },
      { timeoutMs: OPEN_TIMEOUT_MS }
    )
    await openExistingStructuredSession(
      { workspaceId: worktreeId, sessionId },
      { target, present: () => {} }
    )
  } catch (error) {
    toast.error(translate('custom.orchestra.openFailed', "Couldn't open the orchestra"), {
      description: error instanceof Error ? error.message : undefined
    })
  }
}

/** Empty where the workspace's host cannot open one. */
export function useOrchestraCreateItems(groupId: string, offered: boolean): TabBarCreateRowItem[] {
  const t = useTranslate()
  const worktreeId = useAppStoreKey(
    'groupsByWorktree',
    (groups) =>
      Object.keys(groups).find((id) => groups[id].some((group) => group.id === groupId)) ?? null
  )
  const target = useWorktreeRuntimeTarget(worktreeId)
  const supported = useCustomFeature(target, 'orchestra')
  if (!offered || !supported || !target || !worktreeId) {
    return []
  }
  return [
    {
      id: 'custom-orchestra',
      label: t('custom.orchestra.new', 'New Orchestra'),
      icon: <Network className="size-4" />,
      run: () => void openOrchestra(target, worktreeId, groupId)
    }
  ]
}
