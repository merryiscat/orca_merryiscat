import { spawn } from 'node:child_process'

export type CheckResult = { command: string; ok: boolean; exit: number | null; tail: string }

const TAIL = 3000
const LIMIT_MS = 30 * 60 * 1000

function runCheck(command: string, cwd: string): Promise<CheckResult> {
  return new Promise((resolve) => {
    let tail = ''
    const keep = (chunk: Buffer): void => {
      tail = (tail + chunk.toString()).slice(-TAIL)
    }
    const child = spawn(command, {
      cwd,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: LIMIT_MS,
      windowsHide: true
    })
    child.stdout.on('data', keep)
    child.stderr.on('data', keep)
    child.on('error', (error) => resolve({ command, ok: false, exit: null, tail: error.message }))
    child.on('close', (exit) => resolve({ command, ok: exit === 0, exit, tail: tail.trim() }))
  })
}

export async function runChecks(commands: readonly string[], cwd: string): Promise<CheckResult[]> {
  const results: CheckResult[] = []
  for (const command of commands) {
    results.push(await runCheck(command, cwd))
  }
  return results
}

export function describeFailures(results: readonly CheckResult[]): string {
  return results
    .filter(({ ok }) => !ok)
    .map(({ command, exit, tail }) => `$ ${command}  (exit ${exit ?? 'none'})\n${tail}`)
    .join('\n\n')
}
