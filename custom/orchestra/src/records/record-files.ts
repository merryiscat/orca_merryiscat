import { randomBytes } from 'node:crypto'
import {
  appendFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** The record could not be written, so the step it covers must not go ahead. */
export class RecordError extends Error {}

export type Stamped = { v: 1; id: string; at: string }
/** Omit that keeps a union of record kinds apart. */
export type Unstamped<R> = R extends Stamped ? Omit<R, keyof Stamped> : never

export function customHome(): string {
  return process.env.ORCA_CUSTOM_HOME ?? join(homedir(), '.local', 'share', 'orca-custom')
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
}

function guarded(file: string, write: () => void): void {
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    write()
  } catch (error) {
    throw new RecordError(`record not written: ${error instanceof Error ? error.message : 'error'}`)
  }
}

/** Lines are only ever added, one file a month. */
export function appendLine<T extends object>(
  folder: string,
  prefix: string,
  entry: T
): T & Stamped {
  const at = new Date().toISOString()
  const stamped = { ...entry, v: 1 as const, id: newId(prefix), at }
  const file = join(customHome(), folder, `${at.slice(0, 7)}.jsonl`)
  guarded(file, () =>
    appendFileSync(file, `${JSON.stringify(stamped)}\n`, { mode: 0o600, flush: true })
  )
  return stamped
}

/** The caller names the shape: only appendLine writes these files. */
export function readLines<T extends Stamped>(folder: string): T[] {
  const path = join(customHome(), folder)
  let files: string[]
  try {
    files = readdirSync(path)
      .filter((name) => name.endsWith('.jsonl'))
      .toSorted()
  } catch {
    return []
  }
  return files
    .flatMap((name) => readFileSync(join(path, name), 'utf8').split('\n'))
    .flatMap((line): T[] => {
      try {
        return line ? [JSON.parse(line)] : []
      } catch {
        // A crash can cut the last line short; the lines before it still count.
        return []
      }
    })
}

export function writeWhole(name: string, value: unknown, replace: boolean): void {
  const file = join(customHome(), name)
  guarded(file, () => {
    const text = JSON.stringify(value, null, 2)
    if (!replace) {
      writeFileSync(file, text, { mode: 0o600, flag: 'wx' })
      return
    }
    // Readers must never see half a file.
    const draft = `${file}.${newId('tmp')}`
    writeFileSync(draft, text, { mode: 0o600, flush: true })
    renameSync(draft, file)
  })
}

export function readWhole<T>(name: string): T | null {
  try {
    return JSON.parse(readFileSync(join(customHome(), name), 'utf8'))
  } catch {
    return null
  }
}
