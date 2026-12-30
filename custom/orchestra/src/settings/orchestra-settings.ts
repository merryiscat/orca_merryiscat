import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { customHome } from '../records/record-files.ts'
import {
  DEFAULT_MODELS,
  MODELS,
  type Model,
  type Tier,
  type TierModels
} from '../rules/assignment.ts'

export const ASK_KINDS = ['delete', 'deploy', 'payment', 'secret'] as const
/** Work the person decides unless they handed the kind over in settings. */
export type AskKind = (typeof ASK_KINDS)[number]

export type OrchestraSettings = {
  ask: Record<AskKind, boolean>
  models: TierModels
}

const DEFAULTS: OrchestraSettings = {
  ask: { delete: true, deploy: true, payment: true, secret: true },
  models: DEFAULT_MODELS
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? { ...value } : {}
}

export function parseSettings(value: unknown): OrchestraSettings {
  const { ask: rawAsk, models: rawModels } = record(value)
  const ask = record(rawAsk)
  const models = record(rawModels)
  const model = (tier: Tier): Model =>
    MODELS.find((name) => name === models[tier]) ?? DEFAULTS.models[tier]
  return {
    // Only an explicit false hands a kind over; anything damaged keeps asking.
    ask: {
      delete: ask.delete !== false,
      deploy: ask.deploy !== false,
      payment: ask.payment !== false,
      secret: ask.secret !== false
    },
    models: { easy: model('easy'), normal: model('normal'), hard: model('hard') }
  }
}

export function loadSettings(): OrchestraSettings {
  try {
    return parseSettings(JSON.parse(readFileSync(join(customHome(), 'settings.json'), 'utf8')))
  } catch {
    return DEFAULTS
  }
}
