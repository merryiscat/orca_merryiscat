import { randomBytes } from 'node:crypto'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { JudgeRecord } from '../assign-task.ts'
import type { Plan } from '../plan/plan.ts'
import type { Assignment, Tier } from '../rules/assignment.ts'

export type TaskKey = { orchestra: string; task: string }
export type UsedAssignment = {
  agent: string
  model: string | null
  effort: string | null
  workspace: string | null
  /** The full model name the provider reported, when Orca has seen it. */
  providerModel: string | null
}
export type DecisionRecord = TaskKey & { v: 1; id: string; at: string } & (
    | {
        kind: 'assign'
        orcaTask: string
        attempt: number
        prev: string | null
        summary: string
        judge: JudgeRecord | null
        guess: Tier
        rule: Assignment
        where: string
      }
    | { kind: 'started'; of: string; dispatch: string; used: UsedAssignment }
    | {
        kind: 'start_failed'
        of: string
        orcaTask: string
        nothingStarted: boolean
        detail: string
      }
    | { kind: 'result'; of: string; result: TaskResult; seconds: number }
  )
export type TaskResult = 'succeeded' | 'failed' | 'rejected'
export type NewDecision = DecisionRecord extends infer R
  ? R extends DecisionRecord
    ? Omit<R, 'v' | 'id' | 'at'>
    : never
  : never
export type Orchestra = {
  v: 1
  id: string
  at: string
  run: string
  workspace: string
  plan: Plan
}

/** The record could not be written, so the step it covers must not go ahead. */
export class RecordError extends Error {}

function home(): string {
  return process.env.ORCA_CUSTOM_HOME ?? join(homedir(), '.local', 'share', 'orca-custom')
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${randomBytes(3).toString('hex')}`
}

function guarded(write: () => void): void {
  try {
    write()
  } catch (error) {
    throw new RecordError(`record not written: ${error instanceof Error ? error.message : 'error'}`)
  }
}

export function appendDecision(entry: NewDecision): DecisionRecord {
  const at = new Date()
  const record = { v: 1 as const, id: newId('d'), at: at.toISOString(), ...entry }
  guarded(() => {
    const file = join(home(), 'decisions', `${at.toISOString().slice(0, 7)}.jsonl`)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    appendFileSync(file, `${JSON.stringify(record)}\n`, { mode: 0o600, flush: true })
  })
  return record
}

export function readDecisions(orchestra: string): DecisionRecord[] {
  const folder = join(home(), 'decisions')
  let files: string[]
  try {
    files = readdirSync(folder)
      .filter((name) => name.endsWith('.jsonl'))
      .toSorted()
  } catch {
    return []
  }
  return files
    .flatMap((name) => readFileSync(join(folder, name), 'utf8').split('\n'))
    .flatMap((line): DecisionRecord[] => {
      try {
        return line ? [JSON.parse(line)] : []
      } catch {
        // A crash can cut the last line short; the lines before it still count.
        return []
      }
    })
    .filter((record) => record.orchestra === orchestra)
}

export function saveOrchestra(orchestra: Orchestra): void {
  guarded(() => {
    const folder = join(home(), 'orchestras')
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    writeFileSync(join(folder, `${orchestra.id}.json`), JSON.stringify(orchestra, null, 2), {
      mode: 0o600,
      flag: 'wx'
    })
  })
}

export function loadOrchestra(id: string): Orchestra | null {
  if (!/^o-[a-z0-9]+$/.test(id)) {
    return null
  }
  try {
    return JSON.parse(readFileSync(join(home(), 'orchestras', `${id}.json`), 'utf8'))
  } catch {
    return null
  }
}
