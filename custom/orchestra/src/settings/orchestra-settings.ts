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
import type { PaceRule } from '../rules/model-limits.ts'

export const ASK_KINDS = ['delete', 'deploy', 'payment', 'secret'] as const
/** Work the person decides unless they handed the kind over in settings. */
export type AskKind = (typeof ASK_KINDS)[number]

export type OrchestraSettings = {
  ask: Record<AskKind, boolean>
  models: TierModels
}

export type LoadedSettings = OrchestraSettings & { pace: PaceRule }

const DEFAULTS: LoadedSettings = {
  ask: { delete: true, deploy: true, payment: true, secret: true },
  models: DEFAULT_MODELS,
  pace: { fable: true, margin: 10, since: null }
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? { ...value } : {}
}

function parsePace(value: unknown): PaceRule {
  const { fable, margin, since } = record(value)
  const from = typeof since === 'string' ? Date.parse(since) : Number.NaN
  return {
    fable: fable !== false,
    margin:
      typeof margin === 'number' && margin >= 0 && margin <= 100 ? margin : DEFAULTS.pace.margin,
    since: Number.isNaN(from) ? null : from
  }
}

export function parseSettings(value: unknown): LoadedSettings {
  const { ask: rawAsk, models: rawModels, pace } = record(value)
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
    models: { easy: model('easy'), normal: model('normal'), hard: model('hard') },
    pace: parsePace(pace)
  }
}

export function loadSettings(): LoadedSettings {
  try {
    return parseSettings(JSON.parse(readFileSync(join(customHome(), 'settings.json'), 'utf8')))
  } catch {
    return DEFAULTS
  }
}
