import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { OrchestraSettingsWriteResult } from '../../../shared/custom/custom-rpc-results'
import {
  WORKER_MODELS,
  type OrchestraSettings,
  type OrchestraSettingsRead
} from '../../../shared/custom/orchestra-settings'
import { SETTINGS_FILE, updateSettingsFile } from '../update-settings-file'
import { customHome } from './orchestra-records'

// Same reading as custom/orchestra/src/settings: only an explicit false hands a kind over.
const Settings = lazyZodSchema(() => {
  const asks = z.unknown().transform((value) => value !== false)
  const model = (fallback: OrchestraSettings['models']['easy']) =>
    z.enum(WORKER_MODELS).catch(fallback)
  return z.object({
    ask: z
      .object({ delete: asks, deploy: asks, payment: asks, secret: asks })
      .catch({ delete: true, deploy: true, payment: true, secret: true }),
    models: z
      .object({ easy: model('sonnet'), normal: model('opus'), hard: model('fable') })
      .catch({ easy: 'sonnet', normal: 'opus', hard: 'fable' })
  })
})

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? { ...value } : {}
}

function parse(raw: Record<string, unknown>): OrchestraSettingsRead {
  const settings = Settings.parse(raw)
  const revision = createHash('sha256').update(JSON.stringify(settings)).digest('hex').slice(0, 16)
  return { ...settings, revision }
}

async function readRaw(): Promise<Record<string, unknown>> {
  try {
    return record(JSON.parse(await readFile(join(customHome(), SETTINGS_FILE), 'utf8')))
  } catch {
    return {}
  }
}

export async function readOrchestraSettings(): Promise<OrchestraSettingsRead> {
  return parse(await readRaw())
}

export async function writeOrchestraSettings(change: {
  revision: string
  ask?: Partial<OrchestraSettings['ask']>
  models?: Partial<OrchestraSettings['models']>
}): Promise<OrchestraSettingsWriteResult> {
  const raw = await readRaw()
  const { revision, ask, models } = parse(raw)
  if (revision !== change.revision) {
    return { saved: false, settings: { revision, ask, models } }
  }
  const saved = await updateSettingsFile({
    before: { ask: raw.ask ?? null, models: raw.models ?? null },
    after: { ask: { ...ask, ...change.ask }, models: { ...models, ...change.models } }
  })
  return { saved, settings: await readOrchestraSettings() }
}
