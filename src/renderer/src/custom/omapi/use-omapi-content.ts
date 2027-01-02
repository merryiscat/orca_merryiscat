import { useCallback, useEffect, useState } from 'react'
import type { z } from 'zod'
import type { OmapiReadQuery } from '#shared/custom/omapi-screens'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

const READ_TIMEOUT_MS = 20_000
const REREAD_MS = 30_000

export type OmapiRead<T> = {
  /** Undefined until read; null while the host has no records. */
  content: T | null | undefined
  /** The host the content came from: the last one until a newly picked host answers. */
  contentTarget: RuntimeClientTarget | null
  failed: boolean
  busy: boolean
  reload: () => void
}

type Kept<T> = Pick<OmapiRead<T>, 'content' | 'contentTarget' | 'failed'> & { scope: string }

/** A failed read, and the next item of the same screen and project, keep what was read last. */
export function useOmapiContent<T>(
  target: RuntimeClientTarget | null,
  schema: z.ZodType<T>,
  query: OmapiReadQuery,
  { reread = true, rereadMs = REREAD_MS }: { reread?: boolean; rereadMs?: number } = {}
): OmapiRead<T> {
  const { screen, project, item, kind, page } = query
  const scope = screen === 'room' ? `room:${project}` : screen
  const [kept, setKept] = useState<Kept<T> | null>(null)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const reload = useCallback(() => setAttempt((count) => count + 1), [])
  useEffect(() => {
    if (!target) {
      return
    }
    let latest = 0
    let reading = false
    let again = false
    const read = (): void => {
      // Starting over a read still on its way drops its answer: every time, once reads outlast the gap.
      if (reading) {
        again = true
        return
      }
      reading = true
      latest += 1
      const turn = latest
      setBusy(true)
      callRuntimeRpc(
        target,
        'custom.omapi.read',
        { screen, project, item, kind, page },
        { timeoutMs: READ_TIMEOUT_MS }
      )
        .then(({ content }) => schema.nullable().parse(content))
        .then(
          (content) => {
            if (turn === latest) {
              setKept({ scope, content, contentTarget: target, failed: false })
            }
          },
          (error: unknown) => {
            console.warn('[omapi] reading the screen failed', error)
            if (turn === latest) {
              setKept((last) =>
                last?.scope === scope
                  ? { ...last, failed: true }
                  : { scope, content: undefined, contentTarget: null, failed: true }
              )
            }
          }
        )
        .finally(() => {
          reading = false
          if (turn !== latest) {
            return
          }
          setBusy(false)
          if (again) {
            again = false
            read()
          }
        })
    }
    const stop = reread
      ? installWindowVisibilityInterval({
          run: read,
          intervalMs: rereadMs,
          slowWhileUnfocused: true
        })
      : read()
    return () => {
      latest = -1
      stop?.()
    }
  }, [target, schema, screen, project, item, kind, page, scope, attempt, reread, rereadMs])
  const current = kept?.scope === scope ? kept : null
  return {
    content: current?.content,
    contentTarget: current?.contentTarget ?? null,
    failed: current?.failed ?? false,
    busy,
    reload
  }
}
