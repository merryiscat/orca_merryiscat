import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { CustomFeatures } from '../../../../shared/custom/custom-rpc-results'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hasRuntimeRpcErrorCode } from '../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStoreKey } from '@/store/use-app-store-keys'

const NONE: CustomFeatures = { orchestra: false, omapi: false }
const LOCAL = ''
const PROBE_TIMEOUT_MS = 15_000

// The last answer outlives a dropped connection, so an offline host keeps its buttons.
let lastAnswers: ReadonlyMap<string, CustomFeatures> = new Map()
const answerListeners = new Set<() => void>()
const inFlight = new Map<string, Promise<CustomFeatures | null>>()

/** Null when the host did not answer; a host without these requests answers with no features. */
function probe(environmentId: string): Promise<CustomFeatures | null> {
  const running = inFlight.get(environmentId)
  if (running) {
    return running
  }
  const asked = callRuntimeRpc(
    runtimeTargetForOwnerEnvironment(environmentId),
    'custom.status.read',
    undefined,
    { timeoutMs: PROBE_TIMEOUT_MS, background: true }
  )
    .catch((error: unknown) => (hasRuntimeRpcErrorCode(error, 'method_not_found') ? NONE : null))
    .then((features) => {
      if (features) {
        lastAnswers = new Map(lastAnswers).set(environmentId, features)
        answerListeners.forEach((listener) => listener())
      }
      return features
    })
    .finally(() => inFlight.delete(environmentId))
  inFlight.set(environmentId, asked)
  return asked
}

function subscribeAnswers(listener: () => void): () => void {
  answerListeners.add(listener)
  return () => answerListeners.delete(listener)
}

function useHostFeatures(environmentIds: readonly string[]): {
  answers: ReadonlyMap<string, CustomFeatures>
  settled: boolean
} {
  const key = environmentIds.join('\n')
  const answers = useSyncExternalStore(subscribeAnswers, () => lastAnswers)
  const [settledKey, setSettledKey] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const ids = key.split('\n')
    void Promise.all(ids.map(probe)).then(() => {
      if (live) {
        setSettledKey(key)
      }
    })
    const stops = ids
      .filter((id) => id !== LOCAL)
      .map((id) => subscribeRuntimeHostContactRegained(id, () => void probe(id)))
    return () => {
      live = false
      stops.forEach((stop) => stop())
    }
  }, [key])
  return { answers, settled: settledKey === key }
}

export function useCustomFeature(
  target: RuntimeClientTarget | null,
  feature: keyof CustomFeatures
): boolean {
  const id = target?.kind === 'environment' ? target.environmentId : LOCAL
  const { answers } = useHostFeatures([id])
  return target !== null && answers.get(id)?.[feature] === true
}

/** Every host that has the orchestra, this app included; '' is this app. */
export function useOrchestraHostIds(): readonly string[] {
  const paired = useAppStoreKey('runtimeEnvironments', (environments) =>
    environments.map((environment) => environment.id).join('\n')
  )
  const known = paired ? [LOCAL, ...paired.split('\n')] : [LOCAL]
  const { answers } = useHostFeatures(known)
  return known.filter((id) => answers.get(id)?.orchestra)
}

/** The host whose Omapi records the quick menu shows: the first paired server that has them. This app
 *  answers only when paired with none, so a server without them never shows empty screens. */
export function useOmapiHost(): {
  target: RuntimeClientTarget | null
  /** Every host answered and none has Omapi. */
  absent: boolean
} {
  const paired = useAppStoreKey('runtimeEnvironments', (environments) =>
    environments.map((environment) => environment.id).join('\n')
  )
  // Before the server list loads, this app's own answer would close or flash the screens.
  const listed = useAppStoreKey('runtimeEnvironmentCatalogSettled')
  const ids = paired ? paired.split('\n') : [LOCAL]
  const { answers, settled } = useHostFeatures(ids)
  const id = listed ? (ids.find((candidate) => answers.get(candidate)?.omapi) ?? null) : null
  const target = useMemo(
    () => (id === null ? null : runtimeTargetForOwnerEnvironment(id || null)),
    [id]
  )
  return {
    target,
    absent: listed && settled && id === null && ids.every((entry) => answers.has(entry))
  }
}
