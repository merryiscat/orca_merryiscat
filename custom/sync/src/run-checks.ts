import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { childEnv, git } from './git.ts'

export type CheckResult = {
  command: string
  ok: boolean
  exit: number
  seconds: number
  tail?: string
}

const TAIL_LINES = 40
const TAIL_CHARS = 4000

export function runCheck(command: string, cwd: string): Promise<CheckResult> {
  const started = Date.now()
  return new Promise((done, reject) => {
    let output = ''
    const keep = (chunk: string): void => {
      output = (output + chunk).slice(-TAIL_CHARS)
    }
    const child = spawn(command, {
      cwd,
      env: childEnv,
      shell: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    })
    child.stdout.setEncoding('utf8').on('data', keep)
    child.stderr.setEncoding('utf8').on('data', keep)
    child.on('error', reject)
    child.on('close', (exit, signal) => {
      if (exit === null) {
        reject(new Error(`${command} was stopped by ${signal}`))
        return
      }
      const seconds = Math.round((Date.now() - started) / 1000)
      const tail = stripVTControlCharacters(output).trim().split(/\r?\n/).slice(-TAIL_LINES)
      done({
        command,
        ok: exit === 0,
        exit,
        seconds,
        ...(exit === 0 ? {} : { tail: tail.join('\n') })
      })
    })
  })
}

function isDependencyFile(entry: string): boolean {
  return /[\t/]package\.json$|\tpnpm-(?:lock|workspace)\.yaml$/.test(entry)
}

/** Runs the install only when a tracked dependency file differs from the last install. */
export async function installIfNeeded(
  command: string,
  worktree: string
): Promise<CheckResult | null> {
  // With --format, git quotes unusual paths even under -z.
  const files = await git(worktree, 'ls-tree', '-r', '-z', 'HEAD')
  const wanted = createHash('sha256')
    .update(files.split('\0').filter(isDependencyFile).join('\0'))
    .digest('hex')
  const marker = resolve(
    worktree,
    await git(worktree, 'rev-parse', '--git-path', 'sync-upstream-installed')
  )
  if (
    existsSync(join(worktree, 'node_modules')) &&
    existsSync(marker) &&
    readFileSync(marker, 'utf8') === wanted
  ) {
    return null
  }
  // An install cut short must not look finished to the next run.
  rmSync(marker, { force: true })
  const result = await runCheck(command, worktree)
  if (result.ok) {
    writeFileSync(marker, wanted)
  }
  return result
}
