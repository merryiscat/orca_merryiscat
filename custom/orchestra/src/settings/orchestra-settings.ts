import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { customHome } from '../records/record-files.ts'
import type { Tier } from '../rules/assignment.ts'

export const ASK_KINDS = ['delete', 'deploy', 'payment', 'secret'] as const
/** Work the person decides unless they handed the kind over in settings. */
export type AskKind = (typeof ASK_KINDS)[number]
export type TierModel = 'sonnet' | 'opus' | 'fable'

export type OrchestraSettings = {
  ask: Record<AskKind, boolean>
  models: Record<Tier, TierModel>
}

const DEFAULTS: OrchestraSettings = {
  ask: { delete: true, deploy: true, payment: true, secret: true },
  models: { easy: 'sonnet', normal: 'opus', hard: 'fable' }
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? { ...value } : {}
}

export function parseSettings(value: unknown): OrchestraSettings {
  const { ask: rawAsk, models: rawModels } = record(value)
  const ask = record(rawAsk)
  const models = record(rawModels)
  const model = (tier: Tier): TierModel =>
    (['sonnet', 'opus', 'fable'] as const).find((name) => name === models[tier]) ??
    DEFAULTS.models[tier]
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
