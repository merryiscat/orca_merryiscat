import type { ScopeJudgement, SameJudgement } from '../mediate/scope-judgement.ts'
import { appendLine, readLines, type Stamped, type Unstamped } from './record-files.ts'

type OfTask = { orchestra: string; task: string }
export type SideAnswer = { by: string; answer: string }

export type ScopeRecord = Stamped &
  OfTask &
  ScopeJudgement & {
    kind: 'scope'
    /** null when the worker asked in plain text instead of with `ask`. */
    message: string | null
    dispatch: string
    question: string
    design: boolean
  }
export type AnswerRecord = Stamped &
  OfTask & {
    kind: 'answer'
    /** null when the person changed an earlier answer in chat. */
    scope: string | null
    message: string | null
    question: string
    answer: string
    reason: string
    by: string
    other: SideAnswer | null
    agreement: SameJudgement | null
    debate: string | null
    taskState: string
    commit: string | null
    changes: string | null
    how: string | null
    /** Paths this answer lets the task edit beyond its planned scope. */
    widens?: string[]
  }
export type AnswerBookRecord =
  | ScopeRecord
  | AnswerRecord
  | (Stamped &
      OfTask & {
        kind: 'blocked'
        /** null when the server caught an answer nobody had judged. */
        scope: string | null
        why: string
        message?: string | null
        answer?: string
      })
  | (Stamped & OfTask & { kind: 'undelivered'; of: string; detail: string })

export type AskRecord = Stamped &
  (
    | (OfTask & {
        kind: 'open'
        message: string | null
        question: string
        recommend: string
        options: string[]
        why: string
      })
    | (OfTask & { kind: 'closed'; of: string; answer: string })
    /** The answer did not reach the worker, so the question is open again. */
    | (OfTask & { kind: 'undelivered'; of: string; detail: string })
  )
export type OpenAsk = Extract<AskRecord, { kind: 'open' }>

export function appendAnswer<R extends Unstamped<AnswerBookRecord>>(entry: R): R & Stamped {
  return appendLine('answers', 'a', entry)
}

export function readAnswers(orchestra?: string): AnswerBookRecord[] {
  return readLines<AnswerBookRecord>('answers').filter(
    (record) => orchestra === undefined || record.orchestra === orchestra
  )
}

/** What a task may edit: its planned scope and every path an answer that reached it, and still stands, added. */
export function scopeOf(
  orchestra: string,
  { id, scope }: { id: string; scope: string[] }
): string[] {
  const answers = readAnswers(orchestra)
  const lost = new Set(
    answers.flatMap((one) =>
      one.kind === 'undelivered' ? one.of : one.kind === 'answer' && one.changes ? one.changes : []
    )
  )
  const widened = answers.flatMap((one) =>
    one.kind === 'answer' && one.task === id && !lost.has(one.id) ? (one.widens ?? []) : []
  )
  return [...new Set([...scope, ...widened])]
}

export function appendAsk<R extends Unstamped<AskRecord>>(entry: R): R & Stamped {
  return appendLine('asks', 'q', entry)
}

export function readAsks(orchestra?: string): AskRecord[] {
  return readLines<AskRecord>('asks').filter(
    (record) => orchestra === undefined || record.orchestra === orchestra
  )
}

export function openAsks(records: readonly AskRecord[]): OpenAsk[] {
  const closed = new Set<string>()
  for (const record of records) {
    if (record.kind === 'closed') {
      closed.add(record.of)
    } else if (record.kind === 'undelivered') {
      closed.delete(record.of)
    }
  }
  return records.filter(
    (record): record is OpenAsk => record.kind === 'open' && !closed.has(record.id)
  )
}
