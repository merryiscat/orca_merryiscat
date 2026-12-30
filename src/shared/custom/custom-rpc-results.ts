import type { OrchestraSettingsRead } from './orchestra-settings'

export type CustomFeatures = { orchestra: boolean; omapi: boolean }

/** `content` is null while the host has no record for the screen. */
export type OmapiReadResult = { content: unknown; readAt: number }

/** `delivered` is false when the question was already answered; `answer` is then the earlier one. */
export type OrchestraAnswerResult = { delivered: boolean; answer: string | null }
/** Task ids; `running` could not be stopped. */
export type OrchestraStopResult = { stopped: string[]; running: string[] }
/** `saved` is false when someone changed them first; the values are then the current ones. */
export type OrchestraSettingsWriteResult = { saved: boolean; settings: OrchestraSettingsRead }

export type CustomRpcResults = {
  'custom.status.read': CustomFeatures
  'custom.orchestra.open': { sessionId: string }
  'custom.orchestra.stop': OrchestraStopResult
  'custom.asks.answer': OrchestraAnswerResult
  'custom.settings.read': OrchestraSettingsRead
  'custom.settings.write': OrchestraSettingsWriteResult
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
