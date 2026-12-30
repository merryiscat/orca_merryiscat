import { useSyncExternalStore } from 'react'
import { OrchestraChatsFrame, type OrchestraChat } from '../../../../shared/custom/orchestra-chats'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hasRuntimeRpcErrorCode } from '../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'

type HostChats = {
  /** Kept while disconnected, so the last known tasks stay on screen. */
  chats: readonly OrchestraChat[]
  live: boolean
}

const RETRY_MS = 5_000
const NO_HOST: HostChats = { chats: [], live: false }
const hosts = new Map<string, HostChats>()
const listeners = new Set<() => void>()
const hostKey = (target: RuntimeClientTarget): string =>
  target.kind === 'environment' ? target.environmentId : ''

function publish(environmentId: string, next: HostChats | null): void {
  if (next) {
    hosts.set(environmentId, next)
  } else {
    hosts.delete(environmentId)
  }
  listeners.forEach((listener) => listener())
}

/** Reads one host's conductor chats until stopped; '' is this app's own runtime. */
export function followOrchestraChats(
  environmentId: string,
  onChats: (chats: readonly OrchestraChat[]) => void
): () => void {
  let attempt = 0
  let close: (() => void) | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  const connect = (): void => {
    const own = ++attempt
    clearTimeout(retry)
    close?.()
    close = undefined
    const lose = (error?: unknown): void => {
      if (own !== attempt) {
        return
      }
      attempt += 1
      close?.()
      close = undefined
      publish(environmentId, { ...(hosts.get(environmentId) ?? NO_HOST), live: false })
      const refused =
        hasRuntimeRpcErrorCode(error, 'method_not_found') ||
        hasRuntimeRpcErrorCode(error, 'forbidden')
      if (!refused) {
        retry = setTimeout(connect, RETRY_MS)
      }
    }
    void subscribeRuntimeRpc(
      runtimeTargetForOwnerEnvironment(environmentId),
      'custom.orchestra.subscribe',
      undefined,
      {
        onEvent: (value) => {
          const frame = OrchestraChatsFrame.safeParse(value).data
          if (own !== attempt || !frame) {
            return
          }
          if (frame.type === 'end') {
            lose()
            return
          }
          publish(environmentId, { chats: frame.chats, live: true })
          onChats(frame.chats)
        },
        onError: lose,
        onClose: lose
      }
    ).then((handle) => {
      if (own === attempt) {
        close = handle.unsubscribe
      } else {
        handle.unsubscribe()
      }
    }, lose)
  }
  connect()
  const stopContact = environmentId
    ? subscribeRuntimeHostContactRegained(environmentId, connect)
    : undefined
  return () => {
    attempt += 1
    clearTimeout(retry)
    close?.()
    stopContact?.()
    publish(environmentId, null)
  }
}

export function findOrchestraChat(
  target: RuntimeClientTarget,
  sessionId: string
): OrchestraChat | null {
  const { chats } = hosts.get(hostKey(target)) ?? NO_HOST
  return chats.find(({ sessions }) => sessions.includes(sessionId)) ?? null
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Null for a chat that conducts nothing. `live` is false while its host cannot be reached. */
export function useOrchestraChat(
  target: RuntimeClientTarget,
  sessionId: string
): { chat: OrchestraChat | null; live: boolean } {
  const chat = useSyncExternalStore(subscribe, () => findOrchestraChat(target, sessionId))
  const live = useSyncExternalStore(subscribe, () => hosts.get(hostKey(target))?.live ?? false)
  return { chat, live }
}
