export type CustomFeatures = { orchestra: boolean; omapi: boolean }

/** `content` is null while the host has no record for the screen. */
export type OmapiReadResult = { content: unknown; readAt: number }

export type CustomRpcResults = {
  'custom.status.read': CustomFeatures
  'custom.orchestra.open': { sessionId: string }
  'custom.omapi.read': OmapiReadResult
}
