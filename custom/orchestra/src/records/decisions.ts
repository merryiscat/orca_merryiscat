import type { JudgeRecord } from '../assign-task.ts'
import type { CheckResult } from '../run/run-checks.ts'
import type { PlanTask } from '../plan/plan.ts'
import type { Assignment, Tier } from '../rules/assignment.ts'
import { appendLine, readLines, type Stamped, type Unstamped } from './record-files.ts'

export type TaskResult = 'succeeded' | 'failed' | 'rejected'
export type UsedAssignment = {
  agent: string
  model: string | null
  effort: string | null
  workspace: string | null
  /** The full model name the provider reported, when Orca has seen it. */
  providerModel: string | null
}
type OfTask = { orchestra: string; task: string }
type OfOrchestra = { orchestra: string }

export type DecisionRecord = Stamped &
  (
    | (OfTask & {
        kind: 'assign'
        orcaTask: string
        attempt: number
        prev: string | null
        summary: string
        judge: JudgeRecord | null
        guess: Tier
        rule: Assignment
        where: string
      })
    | (OfTask & { kind: 'started'; of: string; dispatch: string; used: UsedAssignment })
    | (OfTask & {
        kind: 'start_failed'
        of: string
        orcaTask: string
        nothingStarted: boolean
        detail: string
      })
    | (OfTask & { kind: 'follow_up'; dispatch: string; before: string; why: string })
    | (OfTask & {
        kind: 'result'
        of: string
        result: TaskResult
        reason: string | null
        seconds: number
      })
    /** `task` is the reviewer. Its verdict counts only while the work still stands at this commit. */
    | (OfTask & {
        kind: 'review_asked'
        commit: string | null
        /** The task whose own worker asked, and so is told the verdict; absent when the conductor did. */
        by?: string
      })
    /** The worker called its work done and waits, still open, for the verdict. */
    | (OfTask & { kind: 'handed_in'; commit: string | null })
    /** The conductor was woken for this task; never twice for the same thing. */
    | (OfTask & { kind: 'conductor_told'; why: string })
    | (OfTask & { kind: 'unplanned'; dispatch: string; workspace: string | null })
    | (OfTask & { kind: 'picked'; reason: string })
    | (OfTask & { kind: 'dropped'; reason: string })
    | (OfTask & { kind: 'conflict'; files: string[] })
    | (OfOrchestra & { kind: 'tasks_added'; tasks: PlanTask[] })
    | (OfOrchestra & {
        kind: 'merged'
        tasks: string[]
        commit: string
        checks: CheckResult[]
        ok: boolean
      })
    | (OfOrchestra & { kind: 'pr'; unit: string; url: string; repo: string; commit: string })
    | (OfOrchestra & { kind: 'stopped' | 'resumed' })
    | (OfOrchestra & { kind: 'handover'; model: string })
    | (OfOrchestra & {
        kind: 'done'
        summary: string
        checked: string[]
        /** What is left and why, when the work could not be finished. */
        left: string | null
      })
  )
export type DecisionKind = DecisionRecord['kind']
/** What moves a task along, as opposed to what is noted about it. */
export const PROGRESS: readonly DecisionKind[] = [
  'assign',
  'started',
  'start_failed',
  'follow_up',
  'result'
]
export type DecisionOf<K extends DecisionKind> = Extract<DecisionRecord, { kind: K }>

export function appendDecision<R extends Unstamped<DecisionRecord>>(entry: R): R & Stamped {
  return appendLine('decisions', 'd', entry)
}

export function readDecisions(orchestra: string): DecisionRecord[] {
  return readLines<DecisionRecord>('decisions').filter((record) => record.orchestra === orchestra)
}

function isKind<K extends DecisionKind>(kind: K) {
  return (record: DecisionRecord): record is DecisionOf<K> => record.kind === kind
}

export function ofKind<K extends DecisionKind>(
  records: readonly DecisionRecord[],
  kind: K
): DecisionOf<K>[] {
  return records.filter(isKind(kind))
}

export function ofTask(records: readonly DecisionRecord[], task: string): DecisionRecord[] {
  return records.filter((record) => 'task' in record && record.task === task)
}

export function lastOf<K extends DecisionKind>(
  records: readonly DecisionRecord[],
  task: string,
  kind: K
): DecisionOf<K> | undefined {
  return ofKind(ofTask(records, task), kind).at(-1)
}

/** The worker conversation to talk to: follow-ups move a task to a new dispatch. */
export function currentDispatch(records: readonly DecisionRecord[], task: string): string | null {
  const talk = ofTask(records, task).filter(
    (record) => record.kind === 'started' || record.kind === 'follow_up'
  )
  return talk.at(-1)?.dispatch ?? null
}

/** Approved and not sent back since. */
export function isPassed(records: readonly DecisionRecord[], task: string): boolean {
  const last = ofTask(records, task).findLast(
    ({ kind }) => kind === 'result' || kind === 'follow_up' || kind === 'assign'
  )
  return last?.kind === 'result' && last.result === 'succeeded'
}

/** Merged with passing checks, and not sent back or restarted since. */
export function isMerged(records: readonly DecisionRecord[], task: string): boolean {
  const last = records.findLast(
    (record) =>
      (record.kind === 'merged' && record.ok && record.tasks.includes(task)) ||
      ((record.kind === 'follow_up' || record.kind === 'assign') && record.task === task)
  )
  return last?.kind === 'merged'
}

/** Which attempt a comparison chose, looked up by any of the attempts. */
export function pickedOf(
  records: readonly DecisionRecord[],
  attempts: readonly string[]
): string | null {
  return ofKind(records, 'picked').findLast(({ task }) => attempts.includes(task))?.task ?? null
}

export function workspacePath(records: readonly DecisionRecord[], task: string): string | null {
  const workspace = lastOf(records, task, 'started')?.used.workspace
  // Orca names a workspace "<repo id>::<path>".
  return workspace ? (workspace.split('::').at(-1) ?? null) : null
}

/** Whether the task's worker handed its work in and was told nothing since: it rests, still open. */
export function isHandedIn(records: readonly DecisionRecord[], task: string): boolean {
  const last = ofTask(records, task).findLast(
    ({ kind }) => PROGRESS.includes(kind) || kind === 'handed_in'
  )
  return last?.kind === 'handed_in'
}

export function isStopped(records: readonly DecisionRecord[]): boolean {
  const last = records.findLast(({ kind }) => kind === 'stopped' || kind === 'resumed')
  return last?.kind === 'stopped'
}
