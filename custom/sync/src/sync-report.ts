import type { CheckResult } from './run-checks.ts'

const EXIT_CODES = {
  conflict: 0,
  checks_failed: 0,
  main_diverged: 0,
  worktree_busy: 0,
  orchestration_changed: 0,
  synced: 10,
  up_to_date: 10,
  failed: 1
} as const

export type SyncStatus = keyof typeof EXIT_CODES

type BranchMove = { before: string | null; after: string | null; pushed: boolean }

/** A null part was never reached. */
export type SyncProgress = {
  checks: CheckResult[]
  orchestration: { changed: boolean; commits: { hash: string; subject: string }[] } | null
  merge: { result: 'nothing_new' | 'merged' | 'conflict'; conflicts: string[] } | null
  main: (BranchMove & { local: 'moved' | 'unchanged' | 'checked_out' | 'missing' | null }) | null
  merryiscat: BranchMove | null
  worktree: string | null
}

export type SyncReport = { at: string } & SyncProgress & {
    reason: string | null
    status: SyncStatus
    exitCode: number
  }

export class HandNeededError extends Error {
  readonly status: SyncStatus

  constructor(status: SyncStatus, reason: string) {
    super(reason)
    this.status = status
  }
}

export function newProgress(): SyncProgress {
  return {
    checks: [],
    orchestration: null,
    merge: null,
    main: null,
    merryiscat: null,
    worktree: null
  }
}

// Orca keeps only the end of a precheck's output, so the verdict goes last.
export function finishReport(
  at: string,
  progress: SyncProgress,
  status: SyncStatus,
  reason: string | null
): SyncReport {
  return { at, ...progress, reason, status, exitCode: EXIT_CODES[status] }
}
