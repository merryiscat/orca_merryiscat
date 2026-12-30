import { updateForkMain } from './fork-main.ts'
import { commitOf, git } from './git.ts'
import { changedFiles, describeFiles, mergeUpstream, openWorktree } from './merge-worktree.ts'
import { findOrchestrationChanges } from './orchestration-changes.ts'
import { installIfNeeded, runCheck } from './run-checks.ts'
import { HandNeededError, type SyncProgress, type SyncStatus } from './sync-report.ts'

export type SyncOptions = {
  repo: string
  worktree: string
  checks: readonly string[]
  install: string
}

export const DEFAULT_CHECKS = ['pnpm tc:node', 'pnpm tc:cli', 'pnpm tc:web']
export const DEFAULT_INSTALL = 'pnpm install --frozen-lockfile'

async function refuseSharedRemote(repo: string): Promise<void> {
  const upstream = await git(repo, 'remote', 'get-url', '--all', 'upstream')
  const origin = await git(repo, 'remote', 'get-url', '--push', '--all', 'origin')
  const shared = origin.split('\n').find((url) => upstream.split('\n').includes(url))
  if (shared) {
    throw new Error('origin pushes to the upstream repository')
  }
}

async function verify(options: SyncOptions, progress: SyncProgress): Promise<void> {
  const { worktree, checks } = options
  const installed = await installIfNeeded(options.install, worktree)
  if (installed) {
    progress.checks.push(installed)
  }
  if (installed?.ok !== false) {
    for (const command of checks) {
      progress.checks.push(await runCheck(command, worktree))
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
  await refuseSharedRemote(repo)
  const upstream = await updateForkMain(repo, progress)

  const before = await commitOf(repo, 'refs/remotes/origin/merryiscat')
  progress.merryiscat = { before, after: before, pushed: false }
  progress.orchestration = await findOrchestrationChanges(repo, upstream, before)

  progress.worktree = worktree
  await openWorktree(repo, worktree, before)
  const merged = await mergeUpstream(worktree, before, upstream, progress)
  if (merged === before) {
    return progress.main?.pushed ? 'synced' : 'up_to_date'
  }
  await verify(options, progress)
  // The checked commit, not HEAD: somebody may commit in the worktree meanwhile.
  await git(worktree, 'push', 'origin', `${merged}:refs/heads/merryiscat`)
  progress.merryiscat = { before, after: merged, pushed: true }
  return progress.orchestration.changed ? 'orchestration_changed' : 'synced'
}
