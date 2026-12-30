export const ASK_KINDS = ['delete', 'deploy', 'payment', 'secret'] as const
export type AskKind = (typeof ASK_KINDS)[number]

export const TASK_TIERS = ['easy', 'normal', 'hard'] as const
export type TaskTier = (typeof TASK_TIERS)[number]

export const WORKER_MODELS = ['sonnet', 'opus', 'fable', 'gpt-6.3-astra'] as const
export type WorkerModel = (typeof WORKER_MODELS)[number]

export type OrchestraSettings = {
  ask: Record<AskKind, boolean>
  models: Record<TaskTier, WorkerModel>
}
/** `revision` names the values read, so a change made meanwhile is not written over. */
export type OrchestraSettingsRead = OrchestraSettings & { revision: string }
