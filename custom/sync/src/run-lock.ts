import { linkSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { syncHome } from './custom-home.ts'

function errorCode(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : undefined
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return errorCode(error) === 'EPERM'
  }
}

function readIfPresent(file: string): string | null {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      return null
    }
    throw error
  }
}

function linkIfFree(from: string, to: string): boolean {
  try {
    linkSync(from, to)
    return true
  } catch (error) {
    if (errorCode(error) === 'EEXIST') {
      return false
    }
    throw error
  }
}

/** Takes the lock and returns its release; throws while another live run holds it. */
export function takeLock(): () => void {
  const lock = join(syncHome(), 'lock')
  const mine = `${lock}.${process.pid}`
  const moved = `${mine}.old`
  const content = `${process.pid}\n${new Date().toISOString()}\n`
  mkdirSync(syncHome(), { recursive: true, mode: 0o700 })
  // Linking a finished file means nobody can read a lock without its pid.
  writeFileSync(mine, content, { mode: 0o600 })
  try {
    while (!linkIfFree(mine, lock)) {
      const held = readIfPresent(lock)
      if (held === null) {
        continue
      }
      const pid = Number.parseInt(held, 10)
      if (pid > 0 && pid !== process.pid && isAlive(pid)) {
        throw new Error(`another run (pid ${pid}) holds ${lock}`)
      }
      try {
        renameSync(lock, moved)
      } catch (error) {
        if (errorCode(error) === 'ENOENT') {
          continue
        }
        throw error
      }
      // Someone else may have replaced the dead lock first; theirs goes back.
      if (readIfPresent(moved) !== held) {
        linkIfFree(moved, lock)
      }
    }
  } finally {
    rmSync(mine, { force: true })
    rmSync(moved, { force: true })
  }
  return () => {
    if (readIfPresent(lock) === content) {
      rmSync(lock, { force: true })
    }
  }
}
