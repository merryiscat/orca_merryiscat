import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { fileExists, requireCustomRoot } from './custom-root'

const TIMEOUT_MS = 15_000
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024
const NOT_NOW = 3

async function omapiProgram(): Promise<string | null> {
  const program = join(await requireCustomRoot(), 'omapi', 'bin', 'omapi')
  // The command is a POSIX script; a Windows host has no records to read.
  return process.platform !== 'win32' && (await fileExists(program)) ? program : null
}

/** Null when this host has no command to run. */
export async function runOmapi(args: readonly string[], input?: unknown): Promise<unknown> {
  const program = await omapiProgram()
  if (!program) {
    return null
  }
  const { code, stdout, stderr, timedOut, outputTruncated } = await runProcess({
    program,
    args: [...args, '--json'],
    ...(input === undefined ? {} : { input: JSON.stringify(input) }),
    timeoutMs: TIMEOUT_MS,
    maxOutputBytes: MAX_OUTPUT_BYTES
  })
  if (code === 0 && !timedOut && !outputTruncated) {
    return JSON.parse(stdout)
  }
  const reason = omapiError(stdout) ?? (stderr.trim() || `exit ${code}`)
  throw new Error(code === NOT_NOW ? `custom_omapi_refused: ${reason}` : `custom_omapi: ${reason}`)
}

function omapiError(stdout: string): string | null {
  try {
    const { error } = JSON.parse(stdout)
    return typeof error === 'string' ? error : null
  } catch {
    return null
  }
}

/** A write needs the command, so a host without it is an error rather than an empty answer. */
export async function writeOmapi(args: readonly string[], input?: unknown): Promise<unknown> {
  const answer = await runOmapi(args, input)
  if (answer === null) {
    throw new Error('custom_files_missing')
  }
  return answer
}
