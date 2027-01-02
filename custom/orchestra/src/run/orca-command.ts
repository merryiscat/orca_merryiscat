import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

export type OrcaResult = Record<string, unknown>

export class OrcaError extends Error {}

function executable(): string {
  const { ORCA_CLI_COMMAND, ORCA_TERMINAL_HANDLE } = process.env
  // Outside Orca on Linux, plain "orca" is the GNOME screen reader.
  const fallback = process.platform === 'linux' && !ORCA_TERMINAL_HANDLE ? 'orca-ide' : 'orca'
  return ORCA_CLI_COMMAND || fallback
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readResult(stdout: string): OrcaResult | null {
  try {
    const reply: unknown = JSON.parse(stdout)
    return isRecord(reply) && reply.ok === true && isRecord(reply.result) ? reply.result : null
  } catch {
    return null
  }
}

/** Never retries: the caller cannot know whether a failed command took effect. */
export async function orca(args: readonly string[]): Promise<OrcaResult> {
  try {
    const { stdout } = await run(executable(), [...args, '--json'], {
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true
    })
    const result = readResult(stdout)
    if (result) {
      return result
    }
    throw new OrcaError(stdout.trim().slice(0, 2000) || 'empty reply')
  } catch (error) {
    if (error instanceof OrcaError) {
      throw error
    }
    const output = isRecord(error) ? [error.stdout, error.stderr] : []
    const text = output.filter((part) => typeof part === 'string' && part.trim() !== '').join('\n')
    throw new OrcaError(text.slice(0, 4000) || 'orca could not be run')
  }
}

export function textField(result: OrcaResult, name: string): string {
  const value = result[name]
  if (typeof value !== 'string' || value === '') {
    throw new OrcaError(`the reply has no ${name}`)
  }
  return value
}
