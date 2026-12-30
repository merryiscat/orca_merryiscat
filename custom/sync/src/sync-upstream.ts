import { fetchBranch, updateForkMain } from './fork-main.ts'
import { pushToFork, refuseWrongRemotes } from './fork-remote.ts'
import { commitOf, git } from './git.ts'
import { changedFiles, describeFiles, mergeUpstream } from './merge-worktree.ts'
import { openWorktree } from './open-worktree.ts'
import { findOrchestrationChanges } from './orchestration-changes.ts'
import { installIfNeeded, runCheck, type CheckResult } from './run-checks.ts'
import { HandNeededError, type SyncProgress, type SyncStatus } from './sync-report.ts'

export type SyncOptions = {
  repo: string
  worktree: string
  checks: readonly string[]
  install: string
}

export const DEFAULT_CHECKS = ['pnpm tc:node', 'pnpm tc:cli', 'pnpm tc:web']
export const DEFAULT_INSTALL = 'pnpm install --frozen-lockfile'

async function verify(options: SyncOptions, commit: string, progress: SyncProgress): Promise<void> {
  const { worktree, checks } = options
  const keep = async (result: CheckResult): Promise<void> => {
    progress.checks.push(result)
    const head = await commitOf(worktree, 'HEAD')
    if (head !== commit) {
      throw new HandNeededError(
        'worktree_busy',
        `HEAD moved from ${commit} to ${head} during ${result.command}`
      )
    }
    // The shell's own codes for a command it could not start.
    if (result.exit === 126 || result.exit === 127) {
      throw new Error(`could not run ${result.command}: ${result.tail}`)
    }
  }
  const installed = await installIfNeeded(options.install, worktree)
  if (installed) {
    await keep(installed)
  }
  if (installed?.ok !== false) {
    for (const command of checks) {
      await keep(await runCheck(command, worktree))
    }
  }
  const failed = progress.checks.filter(({ ok }) => !ok).map(({ command }) => command)
  if (failed.length > 0) {
    throw new HandNeededError('checks_failed', `failed: ${failed.join(', ')}`)
  }
  const changed = await changedFiles(worktree)
  if (changed.length > 0) {
    throw new HandNeededError('checks_failed', `the checks changed ${describeFiles(changed)}`)
  }
}

/** Fills `progress` as it goes, so a run that throws still shows how far it got. */
export async function syncUpstream(
  options: SyncOptions,
  progress: SyncProgress
): Promise<SyncStatus> {
  const { worktree } = options
  const repo = await git(options.repo, 'rev-parse', '--show-toplevel')
  await refuseWrongRemotes(repo)
  const { received, upstream } = await updateForkMain(repo, progress)

  const before = await fetchBranch(repo, 'origin', 'merryiscat')
  progress.merryiscat = { before, after: before, pushed: false }
  progress.orchestration = await findOrchestrationChanges(repo, upstream, [before, received])

  progress.worktree = worktree
  await openWorktree(repo, worktree, before)
  const merged = await mergeUpstream(worktree, before, upstream, progress)
  if (merged !== before) {
    await verify(options, merged, progress)
    await pushToFork(repo, merged, 'merryiscat')
    progress.merryiscat = { before, after: merged, pushed: true }
  }
  if (progress.orchestration.changed) {
    return 'orchestration_changed'
  }
  return progress.main?.pushed || merged !== before ? 'synced' : 'up_to_date'
}
