import type { SameJudgement } from '../mediate/scope-judgement.ts'
import type { CheckResult } from '../run/run-checks.ts'
import { appendLine, readLines, type Stamped, type Unstamped } from './record-files.ts'

export const VERDICTS = ['pass', 'fix', 'user'] as const
export type Verdict = (typeof VERDICTS)[number]
export type DebateSide = { task: string; model: string; dispatch: string }

export type ReviewRecord = Stamped & { orchestra: string } & (
    | {
        kind: 'review'
        task: string
        by: string
        verdict: Verdict
        /** What has to change, or what the person has to decide. */
        findings: string[]
        /** Worth doing, but no reason to send the work back. */
        later?: string[]
        evidence: string
        checks: CheckResult[]
        commit: string | null
        repeats: SameJudgement | null
        /** The final review these findings came from. */
        of?: string
      }
    | {
        kind: 'final'
        unit: string
        by: string
        verdict: Verdict
        findings: string[]
        later?: string[]
        evidence: string
        commit: string
        /** The task review this verdict rests on, when nobody looked at the whole again. */
        of?: string
      }
    | { kind: 'debate'; topic: string; criteria: string[]; sides: DebateSide[] }
    | { kind: 'debate_round'; of: string; round: number; said: string[]; sides: DebateSide[] }
    | {
        kind: 'debate_end'
        of: string
        said: string[]
        agreed: boolean
        conclusion: string
        common: string[]
        open: { issue: string; sides: string[] }[]
        needed: string[]
      }
  )
export type ReviewKind = ReviewRecord['kind']
export type ReviewOf<K extends ReviewKind> = Extract<ReviewRecord, { kind: K }>

export function appendReview<R extends Unstamped<ReviewRecord>>(entry: R): R & Stamped {
  return appendLine('reviews', 'r', entry)
}

export function readReviews(orchestra?: string): ReviewRecord[] {
  return readLines<ReviewRecord>('reviews').filter(
    (record) => orchestra === undefined || record.orchestra === orchestra
  )
}

export function reviewsOf<K extends ReviewKind>(
  records: readonly ReviewRecord[],
  kind: K
): ReviewOf<K>[] {
  return records.filter((record): record is ReviewOf<K> => record.kind === kind)
}
