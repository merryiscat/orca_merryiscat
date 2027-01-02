import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { OrchestraChat } from '#shared/custom/orchestra-chats'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { readOrchestraChats } from './orchestra-chats'
import { customHome, RECORD_FOLDERS } from './orchestra-records'

type Listener = (chats: OrchestraChat[]) => void
type Runtime = Pick<OrcaRuntimeService, 'parts'>

const SETTLE_MS = 150

/** One reader for every window: record files and the orchestration database wake it. */
class OrchestraChatsWatch {
  private readonly listeners = new Set<Listener>()
  private watching: AbortController | undefined
  private stopDatabase: (() => void) | undefined
  private timer: ReturnType<typeof setTimeout> | undefined
  private last: { text: string; chats: OrchestraChat[] } | undefined
  private reading = false
  private again = false

  constructor(private readonly runtime: Runtime) {}

  add(listener: Listener): () => void {
    this.listeners.add(listener)
    if (this.listeners.size === 1) {
      this.stopDatabase = this.runtime.parts.orchestration.crewDatabaseWatch.changes.subscribe(
        this.wake
      )
      this.watching = new AbortController()
      void this.watchFolders(this.watching.signal)
    }
    if (this.last) {
      listener(this.last.chats)
    }
    this.wake()
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) {
        this.close()
      }
    }
  }

  private close(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.stopDatabase?.()
    this.watching?.abort()
    this.watching = undefined
    this.last = undefined
  }

  private async watchFolders(signal: AbortSignal): Promise<void> {
    // Lazy, as the watcher child's launch graph is heavy to import.
    const { subscribeViaWatcherProcess } =
      await import('../../../filesystem/watcher-process/parcel-watcher-process')
    for (const folder of RECORD_FOLDERS) {
      const path = join(customHome(), folder)
      try {
        await mkdir(path, { recursive: true, mode: 0o700 })
        if (signal.aborted) {
          return
        }
        // Not watchDirectoryEntries: it needs the names beforehand, and every orchestra adds a file.
        const subscription = await subscribeViaWatcherProcess(
          path,
          (error) => {
            if (error) {
              console.warn('[custom] record watch failed', error)
            }
            this.wake()
          },
          {},
          { onInterruption: this.wake, onOverflow: this.wake, signal }
        )
        const stop = (): void => void subscription.unsubscribe().catch(() => {})
        if (signal.aborted) {
          stop()
          return
        }
        signal.addEventListener('abort', stop, { once: true })
      } catch (error) {
        if (!signal.aborted) {
          console.warn('[custom] cannot watch the orchestra records', error)
        }
      }
    }
    // Lines written while the folders were being opened.
    this.wake()
  }

  private readonly wake = (): void => {
    if (this.listeners.size > 0) {
      this.timer ??= setTimeout(() => {
        this.timer = undefined
        void this.read()
      }, SETTLE_MS)
    }
  }

  private async read(): Promise<void> {
    if (this.reading) {
      this.again = true
      return
    }
    this.reading = true
    try {
      const chats = await readOrchestraChats(this.runtime)
      const text = JSON.stringify(chats)
      if (this.listeners.size > 0 && text !== this.last?.text) {
        this.last = { text, chats }
        this.listeners.forEach((listener) => listener(chats))
      }
    } catch (error) {
      console.warn('[custom] could not read the orchestras', error)
    } finally {
      this.reading = false
      if (this.again) {
        this.again = false
        this.wake()
      }
    }
  }
}

const watches = new WeakMap<Runtime, OrchestraChatsWatch>()

export function watchOrchestraChats(runtime: Runtime, listener: Listener): () => void {
  let held = watches.get(runtime)
  if (!held) {
    held = new OrchestraChatsWatch(runtime)
    watches.set(runtime, held)
  }
  return held.add(listener)
}
