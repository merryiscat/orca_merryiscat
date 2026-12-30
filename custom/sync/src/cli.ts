import { appendFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { syncHome } from './custom-home.ts'
import { takeLock } from './run-lock.ts'
import {
  finishReport,
  HandNeededError,
  newProgress,
  type SyncReport,
  type SyncStatus
} from './sync-report.ts'
import { DEFAULT_CHECKS, DEFAULT_INSTALL, syncUpstream, type SyncOptions } from './sync-upstream.ts'

function readOptions(args: string[]): SyncOptions {
  const { values } = parseArgs({
    args,
    options: {
      repo: { type: 'string' },
      worktree: { type: 'string' },
      check: { type: 'string', multiple: true },
      install: { type: 'string' }
    }
  })
  return {
    repo: resolve(values.repo ?? join(import.meta.dirname, '..', '..', '..')),
    worktree: resolve(values.worktree ?? join(syncHome(), 'worktree')),
    checks: values.check ?? DEFAULT_CHECKS,
    install: values.install ?? DEFAULT_INSTALL
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function record(report: SyncReport): void {
  mkdirSync(syncHome(), { recursive: true, mode: 0o700 })
  const file = join(syncHome(), `${report.at.slice(0, 7)}.jsonl`)
  appendFileSync(file, `${JSON.stringify(report)}\n`, { mode: 0o600, flush: true })
}

export async function main(args: string[]): Promise<void> {
  const at = new Date().toISOString()
  const progress = newProgress()
  let release = (): void => {}
  let finished = false

  const finish = (status: SyncStatus, reason: string | null): void => {
    if (finished) {
      return
    }
    finished = true
    let report = finishReport(at, progress, status, reason)
    try {
      record(report)
      release()
    } catch (error) {
      const failure = `could not write the record: ${errorText(error)}`
      report = finishReport(at, progress, 'failed', reason ? `${failure}\n${reason}` : failure)
    }
    // Orca shows the last stderr line as why a run was skipped, so only failures write there.
    if (report.status === 'failed') {
      process.stderr.write(`${report.reason?.replaceAll(/\s*\n\s*/g, ' ')}\n`)
    }
    process.exitCode = report.exitCode
    process.stdout.write(`${JSON.stringify(report)}\n`)
  }

  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
    process.once(signal, () => {
      finish('failed', `stopped by ${signal}`)
      process.stdout.write('', () => process.exit())
    })
  }

  try {
    const options = readOptions(args)
    release = takeLock()
    finish(await syncUpstream(options, progress), null)
  } catch (error) {
    finish(error instanceof HandNeededError ? error.status : 'failed', errorText(error))
  }
}
