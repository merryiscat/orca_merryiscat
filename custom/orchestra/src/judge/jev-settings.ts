import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseEnv } from 'node:util'

export type JevEndpoint = { url: string; key: string; model: string }
export type JevSettings =
  | { ok: true; endpoint: JevEndpoint }
  | { ok: false; reason: 'settings'; detail: string }

/** A key only ever goes to the service that issued it. */
const KEY_NAME_BY_HOST: Record<string, string> = {
  'api.typesafe.ai': 'TYPESAFE_API_KEY',
  'openrouter.ai': 'OPENROUTER_API_KEY'
}

function fail(detail: string): JevSettings {
  return { ok: false, reason: 'settings', detail }
}

export function resolveEndpoint(env: Record<string, string | undefined>): JevSettings {
  const { JEV_API_URL: url, JEV_MODEL: model } = env
  if (!url || !model || !URL.canParse(url)) {
    return fail('JEV_API_URL or JEV_MODEL is missing or malformed')
  }
  const { protocol, host, username } = new URL(url)
  const keyName = Object.hasOwn(KEY_NAME_BY_HOST, host) ? KEY_NAME_BY_HOST[host] : undefined
  if (protocol !== 'https:' || username !== '' || !keyName) {
    return fail('JEV_API_URL is not a known service')
  }
  const key = env[keyName]
  return key ? { ok: true, endpoint: { url, key, model } } : fail(`${keyName} is empty`)
}

/** Linked worktrees have no .env of their own; the main checkout's one serves them all. */
export function findEnvFile(repoRoot: string): string {
  const own = join(repoRoot, '.env')
  const git = join(repoRoot, '.git')
  if (existsSync(own) || !existsSync(git) || !statSync(git).isFile()) {
    return own
  }
  const gitDir = /^gitdir: (.+)$/m.exec(readFileSync(git, 'utf8'))?.[1]
  return gitDir ? join(dirname(resolve(repoRoot, gitDir, '..', '..')), '.env') : own
}

export function loadJevSettings(): JevSettings {
  const repoRoot = resolve(import.meta.dirname, '../../../..')
  const file = process.env.ORCA_CUSTOM_ENV_FILE ?? findEnvFile(repoRoot)
  try {
    if (process.platform !== 'win32' && (statSync(file).mode & 0o077) !== 0) {
      return fail('.env is readable by others; run chmod 600')
    }
    return resolveEndpoint(parseEnv(readFileSync(file, 'utf8')))
  } catch {
    return fail('.env could not be read')
  }
}
