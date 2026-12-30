import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import {
  sealStructuredSessionChildAsync,
  STRUCTURED_CHILD_ENV_TO_DELETE
} from '../../runtime/agent-session/environment/structured-session-child-env'
import { requireCustomRoot } from '../custom-root'

const TIMEOUT_MS = 60_000
/** Exit number of a step that is valid but came too late or too early. */
const NOT_NOW = 3

export class DispatcherNotNowError extends Error {}

function inheritedEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      value === undefined || STRUCTURED_CHILD_ENV_TO_DELETE.includes(name) ? [] : [[name, value]]
    )
  )
}

/** Runs the dispatcher as the conductor's chat, which owns the run the command writes to. */
export async function runDispatcher(
  conductor: string,
  args: readonly string[],
  input = ''
): Promise<unknown> {
  const { env } = await sealStructuredSessionChildAsync({
    sessionId: conductor,
    spawnToken: '',
    env: inheritedEnv(),
    inheritedEnvToDelete: STRUCTURED_CHILD_ENV_TO_DELETE
  })
  const command = join(await requireCustomRoot(), 'orchestra', 'bin', 'orchestra')
  const { code, stdout, stderr, timedOut } = await runProcess({
    program: process.execPath,
    args: [command, ...args],
    env: process.versions.electron ? { ...env, ELECTRON_RUN_AS_NODE: '1' } : env,
    input,
    timeoutMs: TIMEOUT_MS
  })
  if (code === NOT_NOW) {
    throw new DispatcherNotNowError(stderr.trim())
  }
  if (code !== 0 || timedOut) {
    throw new Error(stderr.trim() || `orchestra ${args[0]} ended with ${code}`)
  }
  return stdout ? JSON.parse(stdout) : null
}
