import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useOrchestraChat } from './orchestra-chats-feed'

const STOP_TIMEOUT_MS = 90_000

type StopControls = { isWorking?: boolean; onStop?: () => void; escapeStops?: boolean }

async function stopWorkers(target: RuntimeClientTarget, sessionId: string): Promise<void> {
  const failed = translate('custom.orchestra.stopFailed', "Couldn't stop every task")
  try {
    const { running } = await callRuntimeRpc(
      target,
      'custom.orchestra.stop',
      { sessionId },
      { timeoutMs: STOP_TIMEOUT_MS }
    )
    if (running.length > 0) {
      toast.error(failed, { description: running.join(', ') })
    }
  } catch (error) {
    toast.error(failed, { description: error instanceof Error ? error.message : undefined })
  }
}

/** While tasks run, a conductor chat's Stop ends them along with its own turn. */
export function useConductorStop<T extends StopControls>(
  target: RuntimeClientTarget,
  sessionId: string,
  controls: T
): T {
  const { chat, live } = useOrchestraChat(target, sessionId)
  const running = chat?.tasks.some(({ state }) => state === 'working' || state === 'asks')
  if (!live || !running) {
    return controls
  }
  return {
    ...controls,
    isWorking: true,
    // Escape is pressed too easily to end every task.
    escapeStops: false,
    onStop: () => {
      controls.onStop?.()
      void stopWorkers(target, sessionId)
    }
  }
}
