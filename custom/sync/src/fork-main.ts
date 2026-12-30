import { pushToFork } from './fork-remote.ts'
import { commitOf, findCommit, git, isAncestor, tryGit } from './git.ts'
import { HandNeededError, type SyncProgress } from './sync-report.ts'

/** Names the tracking ref and ignores the clone's own fetch mapping, which may be narrower or move other refs. */
export async function fetchBranch(repo: string, remote: string, branch: string): Promise<string> {
  const tracking = `refs/remotes/${remote}/${branch}`
  await git(repo, 'fetch', '--no-tags', '--refmap=', remote, `+refs/heads/${branch}:${tracking}`)
  return commitOf(repo, tracking)
}

async function moveLocalMain(
  repo: string,
  upstream: string
): Promise<NonNullable<SyncProgress['main']>['local']> {
  const local = await findCommit(repo, 'refs/heads/main')
  if (!local) {
    return 'missing'
  }
  if (local === upstream) {
    return 'unchanged'
  }
  const worktrees = await git(repo, 'worktree', 'list', '--porcelain')
  if (worktrees.split('\n').includes('branch refs/heads/main')) {
    return 'checked_out'
  }
  // Fetching from itself moves the branch forward only, and refuses one that is in use.
  const { code } = await tryGit(
    repo,
    'fetch',
    '--no-tags',
    '--no-prune',
    '.',
    'refs/remotes/upstream/main:refs/heads/main'
  )
  return code === 0 ? 'moved' : 'unchanged'
}

/** Brings the fork's main from `received` up to `upstream`. */
export async function updateForkMain(
  repo: string,
  progress: SyncProgress
): Promise<{ received: string; upstream: string }> {
  const upstream = await fetchBranch(repo, 'upstream', 'main')
  const before = await fetchBranch(repo, 'origin', 'main')
  const main = { before, after: before, pushed: false, local: null }
  progress.main = main

  const diverged: string[] = []
  for (const ref of ['refs/remotes/origin/main', 'refs/heads/main']) {
    const commit = await findCommit(repo, ref)
    if (commit && !(await isAncestor(repo, commit, upstream))) {
      diverged.push(ref)
    }
  }
  if (diverged.length > 0) {
    throw new HandNeededError(
      'main_diverged',
      `${diverged.join(' and ')} has commits that upstream/main does not`
    )
  }

  if (before !== upstream) {
    await pushToFork(repo, upstream, 'main')
    progress.main = { ...main, after: upstream, pushed: true }
  }
  progress.main.local = await moveLocalMain(repo, upstream)
  return { received: before, upstream }
}
