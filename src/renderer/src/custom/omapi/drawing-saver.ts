import { ARCH_UPLOAD_PART_CHARS } from '../../../../shared/rpc-contract/custom-params'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

const TIMEOUT_MS = 30_000

export async function sendUpload(target: RuntimeClientTarget, text: string): Promise<string> {
  const upload = createNonSecureContextUuid()
  for (let part = 0; part * ARCH_UPLOAD_PART_CHARS < text.length; part++) {
    await callRuntimeRpc(
      target,
      'custom.omapi.arch.upload',
      {
        upload,
        part,
        text: text.slice(part * ARCH_UPLOAD_PART_CHARS, (part + 1) * ARCH_UPLOAD_PART_CHARS)
      },
      { timeoutMs: TIMEOUT_MS }
    )
  }
  return upload
}

/** `changed`: another save landed since this drawing was read. */
export type SaveState = 'saved' | 'saving' | 'failed' | 'changed'
type DrawingChange = { scene?: unknown; title?: string; project?: string }

const mergeChanges = (older: DrawingChange | null, newer: DrawingChange | null): DrawingChange => ({
  ...older,
  ...newer
})

/** One drawing's saves, one at a time; it finishes the last one after the screen is left. */
export class DrawingSaver {
  private pending: DrawingChange | null = null
  private running = false
  state: SaveState = 'saved'

  constructor(
    private readonly target: RuntimeClientTarget,
    readonly id: string,
    public version: number,
    private readonly onState: (state: SaveState) => void
  ) {}

  change(change: DrawingChange): void {
    this.pending = mergeChanges(this.pending, change)
    void this.run()
  }

  retry(): void {
    void this.run()
  }

  private show(state: SaveState): void {
    this.state = state
    this.onState(state)
  }

  private async run(): Promise<void> {
    if (this.running || !this.pending || this.state === 'changed') {
      return
    }
    this.running = true
    const change = this.pending
    this.pending = null
    this.show('saving')
    try {
      const { scene, ...named } = change
      const upload =
        scene === undefined ? undefined : await sendUpload(this.target, JSON.stringify(scene))
      const { version } = await callRuntimeRpc(
        this.target,
        'custom.omapi.arch.save',
        { id: this.id, version: this.version, ...named, upload },
        { timeoutMs: TIMEOUT_MS }
      )
      this.version = version
      this.running = false
      this.show('saved')
      void this.run()
    } catch (error) {
      console.warn('[omapi] saving the drawing failed', error)
      this.running = false
      this.pending = mergeChanges(change, this.pending)
      this.show(String(error).includes('drawing_changed') ? 'changed' : 'failed')
    }
  }
}
