export type CustomFeatures = { orchestra: boolean; omapi: boolean }

/** `content` is null while the host has no record for the screen. */
export type OmapiReadResult = { content: unknown; readAt: number }

export type CustomRpcResults = {
  'custom.status.read': CustomFeatures
  'custom.orchestra.open': { sessionId: string }
  'custom.omapi.read': OmapiReadResult
  'custom.omapi.service': { running: boolean }
  'custom.omapi.board.write': { ok: true }
  'custom.omapi.settings.save': { ok: true }
  'custom.omapi.arch.create': { id: string; version: number }
  'custom.omapi.arch.upload': { ok: true }
  'custom.omapi.arch.save': { version: number }
  'custom.omapi.arch.export': { path: string }
  'custom.omapi.arch.delete': { ok: true }
}
