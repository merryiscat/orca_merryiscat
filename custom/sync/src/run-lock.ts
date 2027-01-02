import { linkSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

function lockNumbers(folder: string): number[] {
  return readdirSync(folder)
    .map((name) => Number(/^lock\.(\d+)$/.exec(name)?.[1] ?? 0))
    .filter((number) => number > 0)
}

/**
 * Takes the lock and returns its release; throws while another live run holds it.
 * The highest-numbered file is the lock, and taking over means creating the next number,
 * which only one run can do. Numbers never go back, so a stale reader cannot win an old one.
 */
export function takeLock(): () => void {
  const folder = syncHome()
  const lockAt = (number: number): string => join(folder, `lock.${number}`)
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  // Linking a finished file means nobody can read a lock without its pid.
  const draft = join(folder, `lock-${process.pid}`)
  writeFileSync(draft, `${process.pid}\n${new Date().toISOString()}\n`, { mode: 0o600 })
  try {
    for (;;) {
      const newest = Math.max(0, ...lockNumbers(folder))
      const pid = Number.parseInt(readIfPresent(lockAt(newest)) ?? '', 10)
      if (pid > 0 && pid !== process.pid && isAlive(pid)) {
        throw new Error(`another run (pid ${pid}) holds ${lockAt(newest)}`)
      }
      const number = newest + 1
      const lock = lockAt(number)
      if (!linkIfFree(draft, lock)) {
        continue
      }
      const numbers = lockNumbers(folder)
      // An old number frees up once a newer holder clears it; that is not a win.
      if (Math.max(...numbers, number) > number) {
        rmSync(lock, { force: true })
        continue
      }
      for (const old of numbers.filter((other) => other < number)) {
        rmSync(lockAt(old), { force: true })
      }
      return () => writeFileSync(lock, 'released\n')
    }
  } finally {
    rmSync(draft, { force: true })
  }
}
