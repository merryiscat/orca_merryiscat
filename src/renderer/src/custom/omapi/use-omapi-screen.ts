import { useCallback, useEffect, useState } from 'react'
import type { OmapiReadResult } from '../../../../shared/custom/custom-rpc-results'
import { omapiLocationKey, type OmapiLocation } from '../../../../shared/custom/omapi-screens'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

const READ_TIMEOUT_MS = 15_000

type ScreenRead = { key: string; result: OmapiReadResult | null; failed: boolean }

/** A failed read keeps what was read last. */
export function useOmapiScreen(
  target: RuntimeClientTarget | null,
  location: OmapiLocation
): { result: OmapiReadResult | null; failed: boolean; busy: boolean; reload: () => void } {
  const key = omapiLocationKey(location)
  const [read, setRead] = useState<ScreenRead | null>(null)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!target) {
      return
    }
    let live = true
    setBusy(true)
    void callRuntimeRpc(
      target,
      'custom.omapi.read',
      {
        screen: location.screen,
        ...(location.screen === 'room' ? { project: location.project } : {})
      },
      { timeoutMs: READ_TIMEOUT_MS }
    )
      .then(
        (result): ScreenRead => ({ key, result, failed: false }),
        (error: unknown) => {
          console.warn('[omapi] reading the screen failed', error)
          return null
        }
      )
      .then((next) => {
        if (!live) {
          return
        }
        setBusy(false)
        setRead(
          (previous) =>
            next ?? { key, result: previous?.key === key ? previous.result : null, failed: true }
        )
      })
    return () => {
      live = false
    }
  }, [target, key, location, attempt])
  const reload = useCallback(() => setAttempt((count) => count + 1), [])
  const current = read?.key === key ? read : null
  return { result: current?.result ?? null, failed: current?.failed ?? false, busy, reload }
}
